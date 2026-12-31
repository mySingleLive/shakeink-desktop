# 04 独立代码审核记录

以下为第 1 轮独立审核子代理（agent-2，`explore`）返回的报告原文（未删改）：

---

**不通过**

# 玄印写作 0.2.0 瘦身发行包重打包 — 独立代码审核报告（第 1 轮）

## 1. 审核结论摘要

本轮按 `thorough` 级别对冻结计划 `02-plan.md`、冻结用例 `03-tests.md`、两份审核通过记录、本批源码/测试改动、`E/drivers/` 六个宿主脚本、`W/workflows/` 三份生成 YAML 及本地预演证据做了只读交叉审核，并运行了定向单测、内存 `tsc` 诊断、workflow 静态检查、审计器自测和若干不触碰项目文件的临时实证。

问题计数：

| 严重度 | 数量 | 概览 |
|---|---:|---|
| `阻断` | 3 | Phase A 包级门禁删除正在写入的 `static-check.log`；负例③写入已被裁剪删除的 `pdfjs-dist/build/` 父目录导致自身 `ENOENT`；本批两个新测试文件存在 3 处 `TS2769`，必使 `REG-TS` 的 `newOnlyTsMain` 非空 |
| `严重` | 2 | 离线审计器在 macOS 宿主用 POSIX `isAbsolute` 判 Windows `launchPath`，会拒绝所有真实 Windows 通过证据；Mac 强制基线门禁在默认 `auditGuestEvidence` 和 CLI 下均可被缺基线报告绕过 |
| `一般` | 7 | gate 证据落盘字段/文件名与 `§7.3` 本地复核契约不一致；RGA 失败路径遗留运行中的 Electron 导致挂起至超时；RGA 报告写入存在外层二次覆盖写路径；审计器 CLI 参数与 `sharpLazy` 键检查不严；单测有 4 处低于冻结用例文本的断言；`PDFS-U05` 每次通过必泄漏临时目录（已实测残留）；`check-workflows.mjs` 有 3 处静态规则盲区 |
| `建议` | 4 | 审计器多导出 1 个内部函数及可选防御断言；自测逐用例 `finally` 清理与注释位置；Windows PDF 极简 env 未实测项提示；PDF 前置 `realpath` 失败时无失败 JSON 与清理 warning 键口径 |

当前时机适合修复：`E/` 下尚无 `source-snapshot`、`W/` 下尚无 `branch.git`/`reg-new`，说明 `S` 尚未构造、`Cb` 尚未推送，远端也没有本轮 orphan 输出/证据分支。以下 `阻断`、`严重` 以及涉及源码/测试/工作流的 `一般` 项应在冻结 `S` 和推送 `Cb` 前一次性修完并复验，不会作废已构建安装包。

---

## 2. 审核范围与核查方法

### 2.1 已逐行阅读的审核对象

- 规格与审核记录：`docs/releases/0.2.0/slim-release-20261225/02-plan.md`、`03-tests.md`、`02-plan-review-3.md`、`03-tests-review-2.md`（另检索了前两轮 review 的相关背景条款）。
- 源码与配置：`electron-builder.config.cjs`（`git diff HEAD`）、`scripts/packaging-slimming.mjs`、`scripts/release-guest-accept.mjs`、`scripts/verify-packaged-pdf-synthetic.mjs`；对照阅读了 `scripts/runtime-dependencies.mjs`、`scripts/inspect-packaged-app.mjs`、`scripts/packaged-resource-probe.cjs`、`scripts/package-desktop.mjs`、`scripts/release-vm-artifact.mjs`、`scripts/release-vm-smoke.mjs`、`scripts/macos-release.mjs`、`desktop/main/novel-import-pdf-client.ts`、`desktop/main/novel-import-pdf-worker.ts`、`tests/fixtures/novel-import-pdf-package-probe.cjs`、`desktop/shared/database-seed.ts`。
- 测试文件：`tests/unit/release-guest-accept.test.ts`、`tests/unit/packaged-pdf-synthetic.test.ts`、`tests/unit/package-slimming.test.ts`、`tests/unit/packaging-config.test.ts`（含 `git diff HEAD` 区分 703 内容，未跟踪文件直接读全文核对既有断言未改）。
- 宿主工具与工作流：`docs/evidence/release-slim-20261225/drivers/` 下 `audit-guest.mjs`、`audit_memory_crosscheck.py`、`run-audit-selftest.mjs`、`check-workflows.mjs`、`gen-workflows.mjs`、`test-push-helper.mjs`；`/tmp/shakeink-slim-release-20261225/workflows/` 三份 YAML（全部经 `js-yaml` 解析核对）。
- 本地证据：`E/tdd/` 下 `red-round1.tap`、`red-round1-check.json`、`green-round3.tap`、`push-helper-selftest.log`、`rel-yml-check.log`、`audit-selftest-r2.log`、`command-catalog-precheck.log`、`local-guest-dryrun-run3/guest-accept.json`、`local-pdf-synthetic/pdf-synthetic-result.json`；本地 staging 包 `package-static-darwin-arm64.json` 与包内目录；基线提交 `5f029f97030e122249405720dbdde6d1b57bd826` 的 `.vm-input` git 对象（`git ls-tree`/`git show` 只读读取）。
- 外部只读参考（仅 GET）：Node v24.18.0 源码 [`debug_utils.cc`](https://raw.githubusercontent.com/nodejs/node/v24.18.0/src/debug_utils.cc)、[`node_report.cc`](https://raw.githubusercontent.com/nodejs/node/v24.18.0/src/node_report.cc)、[`lib/child_process.js`](https://raw.githubusercontent.com/nodejs/node/v24.18.0/lib/child_process.js)，以及 GitHub [`macos-15` runner 镜像清单](https://raw.githubusercontent.com/actions/runner-images/main/images/macos/macos-15-Readme.md)；本地安装的 `app-builder-lib@26.15.3` 的 `AppImageTarget.js`、`appImageUtil.js`、`appLauncher.js`。

### 2.2 实际运行过的只读验证命令与关键输出

所有 `node` 验证均使用 `$HOME/.nvm/versions/node/v24.18.0/bin/node`（Node v24.18.0）。未在主仓跑测试或构建，未执行任何远端或本地 `git push`（`test-push-helper.mjs` 因会调用 `git push` 到临时 bare 仓库，遵守纪律未重跑，采用已有日志加只读源码核对），未启动 QEMU/VM，未读取 `.env`/密钥，未写外网接口。

1. 仓库边界检查：
   - `git rev-parse HEAD` → `9a3ffe05c915190204f893b2a4a7206a97df4eac`。
   - 审核结束时 `git status --porcelain=v1 | wc -l` → `103`（与任务给定 dirty 数一致），`ls -la release` → 空目录。
   - `git ls-files --others --exclude-standard -z` 过滤非 `docs/` → 恰 16 个路径，与 `02-plan.md:325-332` `newFiles` 完全一致；`git check-ignore -v` 确认 `E/` 命中 `.gitignore:30 docs/evidence/`。
   - 对 8 个本批相关源码/测试/配置文件跑 5 条密钥正则扫描 → 0 命中。
2. 主仓与隔离测试树同步核对：`diff -q` 比较 12 个源码/测试/配置文件与 `W/test-new` → 全部 `SAME`。
3. 独立复跑 7 个定向测试文件（cwd 为 `/tmp/shakeink-slim-release-20261225/test-new`）：
   - 命令：`node --import tsx --test --test-reporter=tap tests/unit/package-slimming.test.ts tests/unit/sharp-lazy-loading.test.ts tests/unit/scene-image-decode.test.ts tests/unit/benchmark-script.test.ts tests/unit/release-guest-accept.test.ts tests/unit/packaged-pdf-synthetic.test.ts tests/unit/packaging-config.test.ts`
   - 结果：`{"tests":64,"pass":64,"fail":0,"cancelled":0,"skipped":0,"todo":0}`，顶层 `ok` 64、顶层 `not ok` 0、嵌套 `not ok` 0。
   - 只读解析已有 TAP：`red-round1.tap` 为 `tests:64, pass:35, fail:29`，顶层 `not ok` 恰 29 个、嵌套 `not ok` 0，名称集合精确为 3 个 `SLIM-U05b` + 1 个 `SLIM-U14` + 20 个 `RGA` + 5 个 `PDFS`；`green-round3.tap` 为 `64/64`、无子测试泄漏。
   - AST 统计 `test()` 调用：`packaging-config` 7（0 skip，符合 `TPKG-ARM` 分母）、`release-guest-accept` 20（0 skip）、`packaged-pdf-synthetic` 5（0 skip）。
4. 内存 `tsc` 诊断（`ts.createProgram`，显式 `noEmit: true, incremental: false`，不写任何文件或 `.tsbuildinfo`）：
   - `W/test-new/tsconfig.json`：共 4 条诊断。除已知 D 类 `tests/unit/root-maintenance-main-review.test.ts:188` `TS2304 Cannot find name 'CloseOwner'` 外，本批测试文件有 3 条 `TS2769`：
     - `tests/unit/packaged-pdf-synthetic.test.ts` line 147 col 184；
     - `tests/unit/release-guest-accept.test.ts` line 410 col 143 与 line 415 col 58。
   - `W/test-new/tsconfig.foundation.json`：仅 1 条 `CloseOwner`（本批文件不被 foundation 包含）。
   - 用虚拟 `getSourceFile` 在内存中把两处 env 对象加 `as unknown as NodeJS.ProcessEnv` 后重算完整 Program：总诊断降为 **1**（仅剩 `CloseOwner`），本批 4 个测试文件诊断数为 **0**，证明修复方案有效且不改变运行时 env 键集合。
5. 宿主静态检查与审计自测（实跑）：
   - `node docs/evidence/release-slim-20261225/drivers/check-workflows.mjs /tmp/shakeink-slim-release-20261225/workflows` → 6 组全 `PASS`，末行 `{"passed":true,"checks":6,...}`，退出码 0。
   - `node docs/evidence/release-slim-20261225/drivers/run-audit-selftest.mjs` → `AUDIT-SELF-00..06` 共 7 项全过，`pass 7, fail 0, skipped 0`；运行后 `os.tmpdir()` 无 `audit-self-root-*` 或 `rel-yml-check-*` 残留。
6. 生成器与 YAML 一致性（纯内存捕获，不写 `W/workflows`）：
   - 用 `data:` ESM 模块替换 `gen-workflows.mjs` 的 `node:fs` 导入、拦截 `writeFileSync` 到内存对象后 `import()` 执行，结果三份生成文本与磁盘 YAML **逐字节相等**（`true × 3`）；随后磁盘文件大小/mtime 未变。
   - 原始 `release-020.yml` 文本中 `'push_orphan_dir() ('` 出现次数 = 1；三份 YAML 共 13 处 `push_orphan_dir` 定义规范化后两两相等；当前 69 个 `run` 步骤含 `secrets.` 插值数为 0、同行多 heredoc 起始标记行数为 0；`retry-select` 含 `$GITHUB_OUTPUT` 的行恰 8 行且全部匹配规定格式。
7. 审计器合成证据实证（在 `os.tmpdir()` 下 `mkdtemp`，`finally` 中删除并确认目录不存在）：
   - 合法 Windows `launchPath = 'C:\\Users\\...\\玄印写作.exe'` 的完整合规报告：`auditGuestEvidence` 返回 `passed: false`，reason 指向 `isAbsolute(report.launchPath)`；同环境 `path.isAbsolute(...)` 为 `false`、`win32.isAbsolute(...)` 为 `true`。
   - `mac-arm64` 报告设 `baselineSamples: null`（`gate` 按无基线真实计算且通过）：默认调用返回 `{passed: true, reasons: []}`；传 `requireBaseline: true` 后返回 `passed: false`。
8. Phase A 两个阻断缺陷实证：
   - 在 `/tmp` 临时目录模拟“外层重定向到 `build-info/static-check.log` → 子进程 `rmSync` 并重建 `build-info`”：子进程退出码 `0`，外层 `cat static-check.log` 报 `No such file or directory`（退出 1），临时目录已删除。
   - 本地已裁剪真实包 `node_modules/pdfjs-dist` 顶层只有 `CODE_OF_CONDUCT.md`、`LICENSE`、`cmaps`、`legacy`、`package.json`、`standard_fonts`、`wasm` —— **`build/` 不存在**；`desktop/main/novel-import-pdf-resource-manifest.json` 的 `files` 键中以 `build/` 开头的数量为 `0`。对不存在的 `build/` 目录直接 `writeFileSync` 实测抛 `code: 'ENOENT'`（未创建任何文件）。
9. 真实包与探针结构只读核对：
   - 在 `W/test-new` 用 plain Node 24 动态 `import('./scripts/inspect-packaged-app.mjs')` 成功（仅有 `MODULE_TYPELESS_PACKAGE_JSON` stderr warning，CI `pkgCheckJs` 不要求自身 stderr 为空）；对该包调 `verifyProjectResources` 成功（`projectResources: 653`）。
   - fresh `verifyRuntimeDependencies(appRoot)` 返回 `removed: []`、`skipped: []`、`kept.length: 63`。
   - 本地 `package-static-darwin-arm64.json` 中 `dependencies`：`queryResult: 42`（`typeof === 'number'`）、`pgliteClosed: true`、`exitCode: 0`、`forcedTermination: false`、`compilerWasmMagic: '0061736d'`、sharp `png/2/3`；`locales.kept` 为 `['en.lproj','zh_CN.lproj']`；`prunedFiles` 字节总和 `77,829,694`（≥ `73,400,320`）。
   - 真实 `runtime-dependencies.json` 的 `compilerKeepSet` 精确为 `['query_compiler_fast_bg.postgresql.js', 'query_compiler_fast_bg.postgresql.wasm-base64.js']`，不含 `query_compiler_fast_bg.mysql.wasm-base64.js`。
10. 其他只读核对：
    - `package-lock.json` 共 17 个 musl 包条目均无 `libc`；`muslPackageName` 命中其中 16 个，唯一不命中的 `@unrs/resolver-binding-linux-arm-musleabihf` 仅属于 `eslint-import-resolver-typescript` 开发依赖链，不在生产运行时闭包；本包实际涉及的 `@img/*`、`@napi-rs/canvas-*` musl 包全部命中。
    - `git ls-tree`/`git show 5f029f9`：arm64/x64 `.vm-input` 各恰有 `part-000`–`part-005` 与 `SHA256SUMS.txt`，清单内容与生成器基线哈希/文件名精确一致。
    - RGA 运行时模块命名空间导出恰为规格 23 个函数（无别名、未导出 `mid`）；PDF 模块导出恰为 4 个规定符号。
    - 本地预演 `local-guest-dryrun-run3/guest-accept.json`：`passed: true`、`step: 'complete'`，普通启动及各 Playwright 阶段 `exit` 均为 `{code:0, signal:null}`，`forcedCleanup: false`，`sharpLazy` before `sharpMatches: []`/`sharpCacheEntries: 0`、after 非空；`--lang=ja` 回退记录 `locale: 'zh-CN'`、`passed: true`。本地 PDF 结果恰 14 键、`inkByPage: [2903, 2947]`、两张 PNG 非空，`os.tmpdir()` 无成功路径临时目录残留。
    - 规格 SHA-256 核对：`02-plan.md` = `3b13ea97e65aeda9b663799f2635c1e9a6b5b4aebd4457e6401714a4f282884e`（未变）；`03-tests.md` 当前 = `be4f31953432781cd9c4c5aa57bb5d4bec2ffc7359fa82d5204829430787610b`（因已知 #4 勘误与审核记录中的 `7601ee...` 不同）。
11. 测试残留观察与清理：`PDFS-U05` 在真实 `os.tmpdir()` 中实测留下 8 个 `not-token-dir-*` 与 2 个失败早退残留的 `pdf-guard-home-*`；审核者已清理这 10 个测试专用临时目录并确认剩余匹配数为 0（非项目文件）。

---

## 3. 问题清单（按严重度排序）

### 1. `[阻断]` `pkgCheckJs` 删除外层 shell 正在重定向写入的 `static-check.log`

- **位置**：
  - `docs/evidence/release-slim-20261225/drivers/gen-workflows.mjs:339-341`（`fs.rmSync(buildInfo, ...)`）与 `:571-581`（外层 `node ... > "$RUNNER_TEMP/build-info/static-check.log" 2>&1` 及随后 `cat`）。
  - 生成产物 `/tmp/shakeink-slim-release-20261225/workflows/release-020.yml:130`（package-win）与 `:512`（package-linux）中的 `fs.rmSync(buildInfo, ...)`，对应重定向 `:321`、`:703` 与 `cat` `:324`、`:706`。
- **对应规格**：`02-plan.md:557,561-563,568` 与 `:578,582,587` 要求把包级门禁 stdout/stderr 保存到 `$RUNNER_TEMP/build-info/static-check.log`，并将整个 `build-info` 复制进 `stageOut/build-info` 推入 orphan 分支；`03-tests.md §5.2/§5.3` 要求包级门禁通过。
- **根因**：bash 在执行 `node ... > .../build-info/static-check.log` 前已打开该文件并把 fd 1/2 指向它；Node 脚本开头立即 `fs.rmSync(buildInfo, {recursive:true, force:true})` 把该文件和目录删掉再重建同名空目录。
- **触发场景**：
  - Linux（`package-linux`）：POSIX 允许 unlink 已打开文件，后续所有 `console.log`/`process.stdout.write` 都写进已 unlink 的匿名 inode。即使所有门禁全过、`node` 退出码为 0，bash 下一条 `cat "$RUNNER_TEMP/build-info/static-check.log"` 仍因新目录里没有该文件而报 ENOENT；步骤未写 `|| true`，`-e`/`exit "$rc"` 使步骤失败。即便绕过 `cat`，`build-info` 中也不会有 `static-check.log` 供 orphan 回传。
  - Windows（`package-win`）：shell 重定向打开的文件句柄默认不带 `FILE_SHARE_DELETE`，`fs.rmSync` 删除打开的 `static-check.log` 时会因文件占用抛 `EBUSY`/`EPERM`/`EACCES`，Node 门禁脚本在第一步直接崩溃。
- **审核实证**：`/tmp` 模拟运行中 `node rc=0`，随后 `cat` 返回 `No such file or directory`（状态 1）。
- **精确修复方案**（`gen-workflows.mjs:339-341` 替换为）：
  ```js
  const buildInfo = path.join(rt, 'build-info')
  fs.mkdirSync(buildInfo, { recursive: true })
  ```
  外层 shell 已 `mkdir -p` 且每个 CI job 的 `$RUNNER_TEMP` 是全新目录，不需要在 Node 内清空 `buildInfo`。修改后重新运行 `gen-workflows.mjs` 生成 `W/workflows`，不要手工只改 YAML 而不同步生成器。

---

### 2. `[阻断]` 负例③向已被裁剪删除的 `pdfjs-dist/build/` 直接写文件，`ENOENT` 发生在 `assert.rejects` 之外

- **位置**：
  - `docs/evidence/release-slim-20261225/drivers/gen-workflows.mjs:500-503`（第 502 行 `fs.writeFileSync(p, 'export default {}\n')`）。
  - 生成产物 `/tmp/shakeink-slim-release-20261225/workflows/release-020.yml:292` 与 `:674`。
- **对应规格**：`03-tests.md:154`（`PRUNE-COMPILER-PDF`）规定在 fresh 临时副本塞入 `node_modules/pdfjs-dist/build/pdf.mjs` 后调 `verifyProjectResources` 并断言 `await assert.rejects`，而非让“构造变异的写文件动作”本身失败。
- **根因**：`prunePackagedDependencies`（`scripts/runtime-dependencies.mjs:321` 调 `removeEmptyDirectories`）删除了 `pdfjs-dist` 下所有清空后的目录。封存 profile 中没有任何 `build/` 下的文件，所以裁剪后 `build/` 目录不存在。`runNegative` 中 `mutate(realCopy)` 在 `await assert.rejects` 之前同步执行，`writeFileSync` 因父目录不存在抛 `ENOENT` 后直接穿透 `runNegative`（仅执行 `finally` 删临时目录）导致整个 `pkgCheckJs` 失败。
- **触发场景**：修好问题 1 后，`package-win` 与 `package-linux` 都会走到第 3 个负例并 100% 因 `ENOENT` 失败。
- **审核实证**：本地真实裁剪包 `pdfjs-dist` 无 `build/` 目录，profile `files` 无 `build/` 键；向不存在父目录写文件实测抛 `ENOENT`。而负例文件名本身会被拒绝：`compilerKeepSet` 实测仅 PostgreSQL 两项（负例①的 mysql 文件名不在保留集），`unexpectedPdfjsFiles` 对 `build/pdf.mjs` 判意外（`SLIM-S` 单测 `:317` 亦明确验证该文件名是意外项）。
- **精确修复方案**（`gen-workflows.mjs:500-503` 替换为）：
  ```js
  await runNegative('extra-unsealed-pdfjs-file', copyReal => {
    const p = path.join(copyReal, 'node_modules', 'pdfjs-dist', 'build', 'pdf.mjs')
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, 'export default {}\n')
  })
  ```
  修改后重新生成 `W/workflows`。

---

### 3. `[阻断]` 两个新测试文件有 3 处 `TS2769`，会产生非 D 类 `newOnlyTsMain` 诊断并使 `REG-TS` 失败

- **位置**：
  - `tests/unit/release-guest-accept.test.ts:406` 声明 `env`，在 `:410`（col 143）与 `:415`（col 58）作为 `spawnSync` 的 `env` 触发 `TS2769`。
  - `tests/unit/packaged-pdf-synthetic.test.ts:145` 声明 `cleanEnv`，在 `:147`（col 184）触发 `TS2769`。
- **对应规格**：`03-tests.md:175`（`REG-TS`）硬门禁：四个指定测试文件在两次 `tsc` 诊断并集中的出现数必须为 `0`，且非 D 类 `newOnlyTsMain` 必须为空；`:72`（RGA-U19）与 `:97`（PDFS-U05）规定了运行时 clean env 的精确 3 键。`02-plan.md:78,90` 要求新测试类型正确。
- **根因**：当前类型环境中的 `ProcessEnv` 要求存在 `NODE_ENV` 属性（报错原文：`Property 'NODE_ENV' is missing in type '{ PATH: string; HOME: string; TMPDIR: string; }' but required in type 'ProcessEnv'`）。`{PATH, HOME, TMPDIR}` 字面量推断为窄对象类型，不满足 `SpawnSyncOptions['env']`。GREEN 阶段用 `tsx` 只做转译不做类型检查，因此 64/64 全绿未发现此问题。
- **触发场景**：阶段 2 在 `W/reg-new` 跑 `npm run typecheck -- --pretty false` 时，这三个文件不在 `HEAD` 基线中（且不属于 `trackedChanged` 的 D 集合），按正则提取首行消息后形成非 D 的 `newOnlyTsMain` 签名，直接违反 `newOnlyTsMain` 为空与“4 文件零诊断”两条硬门禁，阻断阶段 2 放行与后续出包。
- **精确修复方案**（保持运行时 env 精确 3 键不变，仅补类型断言；审核者已用完整 Program 内存验证改后本批 4 个测试文件 0 诊断，全仓只剩 D 类 `CloseOwner`）：
  - `tests/unit/release-guest-accept.test.ts:406` 改为：
    ```ts
    const env = {PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: cleanTmp, TMPDIR: cleanTmp} as unknown as NodeJS.ProcessEnv
    ```
  - `tests/unit/packaged-pdf-synthetic.test.ts:145` 改为：
    ```ts
    const cleanEnv = {PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: tmpHome, TMPDIR: tmpHome} as unknown as NodeJS.ProcessEnv
    ```
  - 注意不要直接写 `as NodeJS.ProcessEnv`（审核实测会触发 `TS2352` 转换重叠不足错误，同样新增 2 个诊断）；也不要为绕类型往对象里加 `NODE_ENV` 而偏离冻结 clean env 键集合。

---

### 4. `[严重]` `audit-guest.mjs` 在 macOS 宿主用宿主 `isAbsolute` 校验 Windows `launchPath`，真实 Windows 证据必被拒

- **位置**：`docs/evidence/release-slim-20261225/drivers/audit-guest.mjs:5`（`import {isAbsolute, ...} from 'node:path'`）与 `:108`（`isAbsolute(report.launchPath)`）。
- **对应规格**：`03-tests.md:212` §7.2 第 1 条要求 `report.launchPath` 为非空绝对路径字符串；`02-plan.md:1051` 与 `03-tests.md:274` 规定本地宿主机离线审计 `guest-accept.json`。离线审计在 macOS 宿主机运行，而被审报告由 `windows-2022` 来宾生成。
- **根因**：`node:path` 默认导出绑定宿主平台（本机为 POSIX `path`）。`release-guest-accept.mjs:883` 在 Windows 上写入的 `launchPath = await realpath(options.executable)` 是 `C:\...` 形式盘符路径，POSIX `isAbsolute` 对其一律返回 `false`。
- **触发场景**：Phase B `verify-win-x64` 在 CI 内即使真实全部通过（`job.conclusion === 'success'`、`report.passed === true`），拉回 macOS 宿主跑 `audit-guest.mjs` 或 `auditGuestEvidence` 时第 1 条必判失败，导致 Windows 托管 VM 无法记为通过、阻断 Phase 4 验收结论。
- **审核实证**：合成完整合法 Windows 报告（其他所有 §7.2 字段均合规）实测返回 `passed: false`，失败 reason 正是该行断言。
- **精确修复方案**：
  - `:5` 改为：
    ```js
    import {join, posix, resolve, win32} from 'node:path'
    ```
  - `:108` 改为：
    ```js
    assert.ok(typeof report.launchPath === 'string' && report.launchPath.length > 0 && (target === 'win-x64' ? win32.isAbsolute(report.launchPath) : posix.isAbsolute(report.launchPath)))
    ```
  - 修后用同一个合成 Windows fixture 验证 `auditGuestEvidence` 与 CLI 均返回 `passed: true` / 退出码 0。

---

### 5. `[严重]` Mac（及本地 Linux TCG）强制基线门禁在默认 `auditGuestEvidence` 与 CLI 下未落实

- **位置**：`docs/evidence/release-slim-20261225/drivers/audit-guest.mjs:84`（`requireBaseline = false`）、`:133-135`、`:253-270`（CLI 参数解析与 `auditGuestEvidence` 调用均未传 `requireBaseline`）。
- **对应规格**：
  - `03-tests.md:195-196`（VM-MAC-ARM / VM-MAC-X64）：基线存在且 `baselineCompared === true` 强制；`:196` x64 同样。
  - `03-tests.md:253`（本地 TCG Linux）：强制 `--baseline-executable`，要求 `baselineCompared === true`、`baselineOk === true`。
  - `02-plan.md:271-272,275` 内存门禁适用范围表将上述基线对照列为“强制”。
  - `03-tests.md:189` 规定 `report.args` 只写 `{target, pairs, maxMedianKiB, maxSingleKiB, readyTimeoutMs}`，因此报告内**没有** `baselineExecutable` 回显可供审计器推断调用时是否传了基线。
- **根因**：`auditGuestEvidence` 只有在调用方显式传额外参数 `requireBaseline: true` 时才要求 `baselineSamples` 非空；默认 `false` 时允许 `baselineSamples: null`、`baselineCompared: false`。而文档规定的标准函数签名与 CLI 都没有强制 Mac 基线，CLI 甚至没有入口开启 `requireBaseline`。
- **触发场景**：若 wrapper 或后续改动漏传/未传 `--baseline-executable`，`release-guest-accept.mjs` 无基线分支仍可正常得出 `memory.gate.passed === true` 与 `report.passed === true`，workflow 最终步骤（`FINAL_TARGET_CHECK_JS` 只查 `report.passed` 等）也会给 job `success`；随后默认离线审计同样返回 `passed: true`，强制基线不劣化门禁被静默绕过。
- **审核实证**：构造 `target: 'mac-arm64'`、`baselineSamples: null` 且其余字段全部合规的报告，默认 `auditGuestEvidence` 实测返回 `{passed: true, reasons: []}`；传 `requireBaseline: true` 才拒绝。`audit-guest.mjs` CLI 当前无法传入该开关。
- **精确修复方案**：
  1. `auditGuestEvidence` 内强制 Mac 目标必须有基线（保留 `requireBaseline` 供本地 Linux TCG 显式开启）：
     ```js
     const mustHaveBaseline = requireBaseline || target === 'mac-arm64' || target === 'mac-x64'
     ```
     将 `:133` 改为 `if (mustHaveBaseline) assert.ok(arrOk(m.baselineSamples))`，并保留现有 `:134-135`、`:135`、`:145-149`、`:173-188` 对 `baselineCompared`、`baselineOk`、各 detail 与 `baselineFileSha256` 的检查。
  2. 在 CLI 增加布尔参数 `--require-baseline`（无值），解析后传给 `auditGuestEvidence({..., requireBaseline})`；宿主审计本地 TCG Linux 时显式传 `requireBaseline: true` 或 CLI `--require-baseline`（并可传 `--expected-ready-timeout-ms 180000`）。
  3. 与问题 9 的 CLI 严格参数解析一起实现，避免手写循环把布尔 flag 当成带值 flag 跳过。修复后用本报告 §2.2 第 7 条的临时 fixture 方法复验：Mac 缺基线默认调用与 CLI 均 `passed:false`/退出码 1，传基线正例仍通过。

---

### 6. `[一般]` `gate` 证据落盘文件名与字段名和本地复核规格不一致，且漏检 `completed_at <= now`

- **位置**：
  - `docs/evidence/release-slim-20261225/drivers/gen-workflows.mjs:175`（写 `gate-evidence/input.json`）。
  - `:190-198`（`:190` 只断言 `j.completed_at` 非空；`:194` 写 `producerRunId: input.producerRunId` 而没有 `id`）。
  - `:222`（`mac-dmg-check.json` 写成 `{passed: true, macs: macResults}`）。
  - 对应生成 YAML：`/tmp/shakeink-slim-release-20261225/workflows/release-020-verify.yml:88,105-113`（及 `release-020-retry.yml` 的 `retry-gate` 同段）。
- **对应规格**：
  - `02-plan.md:653` 要求断言两个 package job 的 `completed_at` 非空且均 ≤ gate 当前时间。
  - `02-plan.md:655` 列出 `producer-gate.json` 字段 `` `id`、`head_sha`、`status`、`conclusion`、`path`、`created_at` `` 及 jobs 与 `producersCompletedAtMax`。
  - `02-plan.md:1050`（§7.3 `gate` 证据复核）要求 `mac-dmg-check.json` 两个架构的 `sha256` 与证据 `verify-input.json`（或 `retry-input.json`）中的 `hashes` 一致。
- **根因与触发场景**：生成器把 gate 输入另存为通用名 `input.json`，gate 证据目录中并不存在 `verify-input.json`/`retry-input.json`；`producer-gate.json` 用 `producerRunId` 代替了规格点名的 `id`。按冻结 `§7.3` 编写的本地 gate 复核脚本读取 `evidenceDir/verify-input.json` 或 `producerGate.id` 时，会得到 ENOENT 或 `undefined !== producerRunId`（fail-closed，本地复核无法通过），迫使主代理临时偏离冻结复核契约。`completed_at` 未做 `<= Date.now()` 断言也属于明文检查漏项。`mac-dmg-check.json` 的 `macs` 嵌套层级若与本地读取约定不一致也会产生同样错位。
- **精确修复方案**（统一在生成器改，保持本地复核按冻结字段名读取）：
  - `:175` 改为：
    ```js
    writeFileSync(join(outDir, inputRel.split('/').at(-1)), JSON.stringify(input, null, 2) + '\n')
    ```
    （`inputRel` 在首轮为 `.release-input/verify-input.json`、补验为 `.release-input/retry-input.json`，basename 恰为对应文件名；也可直接复用外层已知输入文件名。）
  - `:190` 改为：
    ```js
    assert.ok(j.completed_at && Number.isFinite(Date.parse(j.completed_at)) && Date.parse(j.completed_at) <= Date.now())
    ```
  - `:194` 改为：
    ```js
    id: run.id, head_sha: run.head_sha, status: run.status, conclusion: run.conclusion,
    ```
  - `:222` 改为扁平架构键（保留顶层 `passed: true`，`gate-final-check.mjs` 现有读取 `.passed` 不受影响，本地可按 `macCheck[target].sha256` 读取）：
    ```js
    writeFileSync(join(outDir, 'mac-dmg-check.json'), JSON.stringify({passed: true, ...macResults}, null, 2) + '\n')
    ```
  - 若主代理希望本地复核直接读取证据目录内的输入副本，`auditGuestEvidence` 的 `input` 也可直接传解析后的该文件内容（并在外层断言与本地 `verify-input.json`/`retry-input.json` 深等）。

---

### 7. `[一般]` RGA 失败路径遗留运行中的 Electron，`launchReady` 中途失败丢失句柄，`ordinary` 早退/错误 Promise 未及时处理

- **位置**（均在 `scripts/release-guest-accept.mjs`）：
  - `launchReady` `:782-795`：`electron.launch` 成功后若 `firstWindow`、主题对话框或账号按钮等待抛错，函数直接 reject，`app`/`child` 句柄没有随错误返回，函数内也没有清理。
  - `theme` `:1024-1070`、`sharp-lazy` `:1075-1140`、`locale-fallback` `:1145-1160`：各 `finally` 仅 `await cleanupTemp(cwd...)`，不关闭/终止未退出应用（`theme` 内 `firstLaunch`/`secondLaunch` 均未在 `finally` 跟踪）。
  - `ordinary` `:909-920`：`ordExitPromise = once(child, 'exit')` 创建后到 `:922` 才 await，标记轮询循环只做 500ms 轮询 `exitCode/signalCode`；若 child 触发 `'error'`，`once` 产生的 Promise 会提前 reject 而无人接管，触发 Node 未处理拒绝（默认直接终止进程，跳过 `main` 的 `catch/finally` 报告写入），或者对 spawn `'error'` 轮询满 `readyTimeoutMs` 才超时（规格 `02-plan.md:187` 要求提前 `exit`/`error` 立即失败）。
  - `measureRun` `:996-1002` 虽有 `SIGKILL` 清理，但 `await app.close()` 没有外层 bounded 保护（SIGKILL 后通常很快返回，风险较低）。
- **对应规格**：`02-plan.md:187,189`（提前退出立即失败；每次启动函数 `finally` 未退出才清理终止并标 `forcedCleanup`）、`:221`（主题 `finally` 未退出时清理并标失败）、`:263`（清理残余临时目录）。
- **触发场景与后果**：在任何目标 OS 上，只要主题、sharp、语言回退阶段发生断言失败或选择器超时，`main` 的 `catch` 会写好 `passed:false` 报告并设 `exitCode = 1`，但活着的 Electron 子进程与 Playwright 连接句柄会保持 Node 事件循环存活，导致 guest Node 进程不退出。外层 `RUN_GUEST_WRAPPER_JS` 的 `spawnSync` 会一直阻塞到 `timeout: 1500000`（25 分钟）才发 SIGTERM；若前置阶段已耗时较多，可能撞上 job `timeout-minutes`（Win/Linux 35、Mac 45），使 `if: always()` 的 `pushev` 证据分支推送来不及完成，丢失失败诊断并浪费托管机时。同时 `cleanupTemp` 会尝试删除仍在运行进程的数据目录（Windows 上大量文件锁定失败，只记 `cleanupWarning`）。此问题**不会**造成假通过（外层报告与 `guest-run.exit` 均失败），故定为 `一般`。
- **精确修复方案**：
  1. 所有 `once(child, 'exit')` 创建后立即挂一个吞错分支防未处理拒绝（不影响原 Promise 之后被 await 时拿到原结果/原异常）：
     ```js
     const exitPromise = once(child, 'exit')
     exitPromise.catch(() => {})
     ```
  2. `launchReady` 把 `electron.launch` 之后的部分包进 `try/catch`，失败时先杀子进程再有界关闭连接后 rethrow：
     ```js
     try {
       // 现有 context/page/errors/dialog 等待逻辑
       return {app, child, exitPromise, context, page, errors, dialog}
     } catch (error) {
       if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL') } catch {} }
       await bounded(app.close().catch(() => {}), 5000, 'launchReady cleanup').catch(() => {})
       throw error
     }
     ```
  3. 在 `theme`/`sharp`/`locale` 各块维护本次启动句柄列表（`launchReady` 返回后即 `handles.push(h)`，确认 `exit` 通过后从列表移除），在 `finally` 中对仍存活的项执行 `child.kill('SIGKILL')`（仅当 `exitCode === null && signalCode === null`）与 `await bounded(h.app.close().catch(() => {}), 5000, 'stage cleanup').catch(() => {})`，**之后**再 `await cleanupTemp(cwd...)`。失败路径抛出原始错误使 `report.passed` 保持 `false`；成功路径句柄列表已空，不会误杀或改写任何 `forcedCleanup: false`。
  4. `ordinary` 把标记轮询与 `ordExitPromise` 用 `Promise.race` 竞争：对 `ordExitPromise` 附加 `.then(pair => { throw new Error('ordinary launch early exit ' + JSON.stringify(pair)) })` 作为竞争分支，使正常提前 `exit` 与 spawn `'error'` 都立即进入外层失败处理，而不是只依赖 500ms 状态轮询。

---

### 8. `[一般]` RGA `guest-accept.json` 存在外层二次覆盖写路径，前置初始化在 `try` 外

- **位置**：`scripts/release-guest-accept.mjs:805-824`（`resolve(evidence)` 与 `await mkdir(evidence)` 在内部 `try` 之前，`:824` 才进入 `try`）和 `:1180-1189`（底部 `main().catch` 内再次 `writeFile(join(dir, 'guest-accept.json'), ...)`）。
- **对应规格**：`02-plan.md:71` 明确写“`main()` 自身处理报告与 `process.exitCode`，外层不再二次覆盖写报告”；`:263` 明确写“参数合法后全程只在一个 `try/catch/finally` 的 `finally` 里**单次写**一次 `guest-accept.json`”。
- **根因与触发场景**：参数解析成功后，若 `evidence` 目录创建失败（如 `--evidence` 指向已存在的普通文件）会在内部 `try` 之前抛错，绕过主报告的 `catch/finally` 结构；随后底部 `.catch` 用另一套最小对象（缺 `target`、`sourceCommit`、各阶段字段）尝试写 `guest-accept.json`。若是内部 `finally` 的 `writeFile` 瞬时失败导致 `main()` reject，底部 `.catch` 还会对同一路径发起**第二次写入**，违反单次写契约。
- **精确修复方案**：
  - 参数解析成功后立即同步构造 `report` 字面量（`startedAt` 等同步字段）和 `const spec = targetSpec(options.target)`（`parseArgs` 已校验 `target` 合法，不会抛错），把 `await mkdir(evidence, {recursive: true})` 放进内部 `try` 开头（或依赖 `finally` 已有的 `mkdir`）；让 `report` 初始化之后所有步骤都在同一个 `try/catch/finally` 内。
  - 底部守卫改为只补退出码、不写文件：
    ```js
    if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
      main().catch(() => {
        process.exitCode = process.exitCode || 1
      })
    }
    ```
  - 非法参数路径仍在最前面的 `try/catch` 设 `process.exitCode = 2` 并直接 `return`，不进入报告写入（现有 `RGA-U19` 已验证）。

---

### 9. `[一般]` `audit-guest.mjs` CLI 参数错误识别不严，`sharpLazy` 部分必需落盘键未检查

- **位置**：`docs/evidence/release-slim-20261225/drivers/audit-guest.mjs:210-227`（`sharpLazy` 检查）、`:253-276`（CLI `for (let i = 0; i < argv.length; i += 2)` 解析与调用）。
- **对应规格**：
  - `03-tests.md:221` 要求 `sharpLazy` 落盘对象含 `before, after, draft, restored, auxBefore, auxAfter, exit, errors, passed`（含 `auxBefore`/`auxAfter`）。
  - `03-tests.md:274` 要求 CLI 参数错误（缺 flag 等）退出码 `2`，`passed:false` 时退出码 `1`。
- **根因与触发场景**：
  - CLI 每两个 token 一组直接把 `k.slice(2)` 放入 `opts`，不检查 key 是否在白名单、不拒绝重复 flag。因此传齐 5 个必需 flag 后再加 `--bogus value`，`opts.bogus` 被静默忽略，审计照常运行并可能退出 `0`（参数错误未退出 2）。`--target bogus` 则在 `record` 内被 `targetSpec` 捕获转为审计失败，退出码 `1` 而非参数错误 `2`。另外 `--expected-ready-timeout-ms` 用 `Number(...)` 转换（如 `' 90000 '` 也能通过 Number 转换），严格性弱于整数文本校验。
  - `sharpLazy` 检查从未访问或断言 `auxBefore`、`auxAfter`：报告删掉这两个自有键后仍可通过审计；`:217` `s.after.sharpMatches.length > 0` 未先判 `Array.isArray`，字符串 `'abc'` 的 `length > 0` 也能通过（运行时实现写的是数组，但审计器面向的是独立复核报告）。
- **精确修复方案**：
  1. `sharpLazy` record 开头与 `after` 检查改为：
     ```js
     const s = report.sharpLazy
     assert.ok(s && typeof s === 'object')
     assert.ok(['before', 'after', 'draft', 'restored', 'auxBefore', 'auxAfter', 'exit', 'errors', 'passed'].every(k => Object.hasOwn(s, k)))
     assert.equal(s.passed, true)
     // ...before 检查保持...
     assert.ok(Array.isArray(s.after.sharpMatches) && s.after.sharpMatches.length > 0)
     ```
  2. 将 CLI 参数解析替换为严格白名单解析（与问题 5 的 `--require-baseline` 一起实现，并保持外层 `if/else` 结构或封装 `async function runCli()` 避免 ESM 顶层 `return` 语法错误）：
     - 值 flag 集合固定为 `evidence, target, ready, input, expected-ready-timeout-ms`；布尔 flag 集合固定为 `require-baseline`。
     - 拒绝非 `--` 开头位置参数、`--flag=value`（或按规格只支持 `--flag value`）、未知 key、重复 key、缺值/下一 token 以 `--` 开头、多余尾 token；要求 5 个值 flag 中前 4 个必填齐全。
     - 预校验 `target` ∈ `{mac-arm64, mac-x64, win-x64, linux-x64}`，`expected-ready-timeout-ms`（若提供）匹配 `/^\d+$/` 且 `Number.isSafeInteger(n) && n > 0`。任一不满足直接 stdout 单行 `{passed:false, reasons:['invalid CLI arguments']}` 并设 `process.exitCode = 2`。
     - 合法时读取 `--ready`/`--input` JSON（JSON 文件本身不可读/非法 JSON 属输入错误，保持退出码 2），再调用 `auditGuestEvidence({evidenceDir: resolve(opts.evidence), target: opts.target, ready, input, expectedReadyTimeoutMs: timeoutVal, requireBaseline: Boolean(opts.requireBaseline)})`，按 `res.passed` 输出单行 JSON 并设退出码 `0`/`1`。
     - 函数内现有的 `expectedReadyTimeoutMs` 正整数断言保留不动（`03-tests.md:274` 要求函数开头断言）。

---

### 10. `[一般]` 4 处单元测试断言低于冻结用例 `03-tests.md §3` 明文要求

实现本身在这些点上经审查是正确的，问题在测试没有锁住冻结规格要求的真值/边界，属于测试保真度偏差：

1. **`SLIM-U05b-B` glibc 包少测 4 个上下文**
   - 位置：`tests/unit/package-slimming.test.ts:353-355`。
   - 规格：`03-tests.md:36` 要求 3 个 glibc 包在**上述所有 ctx**（`linux/glibc`、`linux/musl`、`linux/unknown`、`darwin/glibc`、`win32/glibc` 共 5 种）均返回 `true`；当前只在 `glibcCtx` 一种下断言。
   - 修复：
     ```ts
     for (const name of ['@img/sharp-linux-x64', '@img/sharp-libvips-linux-x64', '@napi-rs/canvas-linux-x64-gnu']) {
       for (const ctx of [glibcCtx, {targetPlatform: 'linux', hostLibc: 'musl'}, {targetPlatform: 'linux', hostLibc: 'unknown'}, {targetPlatform: 'darwin', hostLibc: 'glibc'}, {targetPlatform: 'win32', hostLibc: 'glibc'}]) {
         assert.equal(keepsOptionalPackage(makeMeta(name), ctx), true, `${name} ${JSON.stringify(ctx)}`)
       }
     }
     ```
     （同时 `makeMeta` 当前 `{...entry, name: pkgPath, ...extra}` 未显式带 `optional: true`，lock 条目本身 `optional: true` 结果一致，但建议按 `03-tests.md:31` 顺序写 `{name: pkgPath, ...lockPackages['node_modules/' + pkgPath], optional: true, ...extra}` 并保留 `'libc' in meta === false` 断言。）

2. **`RGA-U14` “恰好 20 个元素且含基库”用例实际把基库切掉了**
   - 位置：`tests/unit/release-guest-accept.test.ts:288`：
     `linux.slice(0,20).concat(['/lib/libc.so.6']).slice(0,20)` 先取前 20 个无 libc 元素，追加 libc 到第 21 位后又 `slice(0,20)` 把 libc 丢掉。
   - 规格：`03-tests.md:68` “恰好 20 个元素（即使含 `libc.so`）返回 `false`”。当前断言不能杀死把 `length <= 20` 误写成 `length < 20`（即 `length >= 20` 且命中基库）的变异。
   - 修复：
     ```ts
     const exactly20WithLibc = linux.slice(0, 19).concat(['/lib/x86_64-linux-gnu/libc.so.6'])
     assert.equal(exactly20WithLibc.length, 20)
     assert.equal(mm.hasSystemModulesPositiveControl(exactly20WithLibc), false)
     ```

3. **`PDFS-U03` 未断言规格列出的输入校验抛错项**
   - 位置：`tests/unit/packaged-pdf-synthetic.test.ts:80-98`。
   - 规格：`03-tests.md:95` 要求对 `platform`/`arch` 非非空字符串、`checkedResourceHashes` 非正整数、`pageCount`/`renderedPages` 非正整数、`inkByPage` 非数组或长度不等于 `renderedPages` 或元素非有限数值、`pdfjsUnexpectedFiles` 非数组、4 个布尔键非布尔值均 `assert.throws`；当前只测了 `workerHash` 非法值与布尔/`pdfjsUnexpectedFiles` 改值后 `passed === false`。
   - 实现核对：`scripts/verify-packaged-pdf-synthetic.mjs:97-107` 的 `assert.ok`/`assert.equal` 确实会对上述所有非法输入同步抛错。
   - 修复：在 `PDFS-U03` 末尾补一组 `assert.throws(() => pm.assemblePdfResult({...valid, [k]: bad}), Error)` 循环，覆盖上述每个键的至少 1–2 个非法值（例如 `platform: ''`、`arch: 1`、`checkedResourceHashes: 0`、`pageCount: 2.5`、`renderedPages: 0`、`inkByPage: [1]`、`inkByPage: [NaN, 1]`、`pdfjsUnexpectedFiles: null`，以及每个布尔键传 `0`/`'true'`）。

4. **`RGA-U19` 未断言临时 cwd 文件数为 0**
   - 位置：`tests/unit/release-guest-accept.test.ts:3`（未导入 `readdirSync`）与 `:417-418`（只断言两个固定文件名不存在）。
   - 规格：`03-tests.md:73` 明确要求“临时 cwd 内文件数仍为 0（无写文件副作用）”。若脚本误写了其他名字的副作用文件，现有断言不会发现。
   - 修复：从 `node:fs` 导入 `readdirSync`，在循环内每次 import 后与无参运行后各加：
     ```ts
     assert.deepEqual(readdirSync(cleanTmp), [])
     ```

---

### 11. `[一般]` `PDFS-U05` 每次通过都泄漏 `wrongPath` 目录，失败早退还泄漏 `tmpHome`

- **位置**：`tests/unit/packaged-pdf-synthetic.test.ts:132-155`。
- **规格/原则**：测试临时目录应在使用后清理；`03-tests.md §1` 隔离与清理原则，以及 `02-plan.md §3` 干净测试树要求。虽然 `03-tests.md:97` 表格本身没写清理代码行，但每次运行必漏目录属于真实测试缺陷。
- **根因与实证**：
  - `root`、`tmpHome`、`wrongPath` 是三次相互独立的 `mkdtemp`（都在 `os.tmpdir()` 下并列）。
  - `finally` 只删 `root`；`tmpHome` 只在 `try` 末尾 `:152` 删除（前面任一断言失败就不会执行到）；`wrongPath`（即 `appCopy`）**任何路径都没有 `rm`**。
  - 审核实测在 macOS `os.tmpdir()` 中发现了 8 个 `not-token-dir-*` 与 2 个早期 RED 失败残留的 `pdf-guard-home-*`。审核者已清理这 10 个测试临时目录（非项目文件）并确认清空。
- **精确修复方案**：把三者放进同一个外层临时根下，由外层 `finally` 统一删除（`wrongPath` 名字仍不含 token 子串，满足用例守卫目的）：
  ```ts
  test('PDFS-U05 child token guard rejects with status 2 without touching target directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pdf-guard-'))
    try {
      const tmpHome = join(root, 'home')
      const wrongPath = join(root, 'not-token-dir')
      const appCopy = wrongPath
      await mkdir(tmpHome, {recursive: true})
      await mkdir(join(appCopy, 'node_modules/pdfjs-dist/cmaps'), {recursive: true})
      // ...其余构造、before 快照与 spawnSync 断言原样...
      // 删除 try 内末尾单独的 await rm(tmpHome, ...)
    } finally {
      await rm(root, {recursive: true, force: true})
    }
  })
  ```
  改后跑一次该测试并检查 `os.tmpdir()` 无 `pdf-guard-*`、`not-token-dir-*` 残留。

---

### 12. `[一般]` `check-workflows.mjs` 有 3 处与 `REL-YML` 明文规则不完全对应的静态盲区

当前生成的三份 YAML 本身均未触发这些盲区（已实测 `doubleHeredocLines: 0`，`retry-select` 的 `$GITHUB_OUTPUT` 行恰 8 行），所以不影响当前产物通过，但预推门禁本身不完全符合冻结检查器规则：

1. **`if`/`runs-on` 的 `needs.<id>` 扫描被 `runs-on` 类型判断包住**
   - 位置：`docs/evidence/release-slim-20261225/drivers/check-workflows.mjs:82-86`。
   - 规格：`03-tests.md:127` 要求扫描该 job 的 `if` 与 `runs-on`（若为字符串）。当前若某 job 的 `runs-on` 不是字符串，连 `job.if` 也不扫描了。
   - 修复：把内层循环移到 `if` 外并各自判字符串：
     ```js
     for (const text of [job.if, job['runs-on']]) {
       if (typeof text !== 'string') continue
       for (const m of text.matchAll(/needs\.([A-Za-z0-9_-]+)/g)) assert.ok(needs.includes(m[1]), `${jid} references needs.${m[1]} not in needs`)
     }
     ```
2. **heredoc 起始标记统计按“行”计数，漏检同一行两个起始标记**
   - 位置：`check-workflows.mjs:220-240`（`heredocRe` 非全局正则，`allMarkers = lines.filter(l => heredocRe.test(l)).length`）。
   - 规格：`03-tests.md:132` ③ 明确写“若同一行出现超过 1 个未闭合 heredoc 起始标记判失败……起始标记总数 === 闭合块总数”。一行写 `cat > a.mjs <<'EOF1'` 且同行再含第二个 `<<'EOF2'` 时，当前 `exec`/`test` 只看第一个，`filter` 也只计 1 行，可能漏判。
   - 修复：预先用带 `g` 的正则对每行做 `matchAll`：
     ```js
     const markerReGlobal = /<<\s*'([A-Za-z_][A-Za-z0-9_]*)'/g
     const markerCountPerLine = lines.map(l => [...l.matchAll(markerReGlobal)].length)
     // 扫描循环内遇到起始行时：assert.equal(markerCountPerLine[i], 1, 'multiple heredocs on one line')
     // body 内原有 heredocRe 禁止断言保留；最后断言：
     assert.equal(markerCountPerLine.reduce((a, b) => a + b, 0), blocks.length)
     ```
3. **`retry-select` 非规定语法的 `$GITHUB_OUTPUT` 写入行不会被计数**
   - 位置：`check-workflows.mjs:131-136` 只统计匹配 `echo "<key>=..." >> "$GITHUB_OUTPUT"` 正则的行。
   - 规格：`03-tests.md:129` 要求“其余步骤不向 `$GITHUB_OUTPUT` 写其他行”。若混入一行 `printf ... >> "$GITHUB_OUTPUT"` 或 `echo ... > "$GITHUB_OUTPUT"`，`foundKeys` 仍是 8 个合法键而漏过。
   - 修复：在现有 3 个断言之外加一行（当前生成 YAML 实测含 `$GITHUB_OUTPUT` 的行恰为这 8 行，添加后仍通过）：
     ```js
     assert.equal(retrySelectRuns.split('\n').filter(l => l.includes('$GITHUB_OUTPUT')).length, 8)
     ```
     同理 `retry target job` 的 `runs-on` 字符串中的 `outputs.<key>` 已被 `:127` 精确全等断言覆盖，无需再改。

---

### 13. `[建议]` `audit-guest.mjs` 多导出一个内部函数，且可补几处低成本防御断言

- **位置**：`docs/evidence/release-slim-20261225/drivers/audit-guest.mjs:57`（`export function verifyFlatManifestDirectory`）。
- **说明**：`03-tests.md:273` 写“导出两个函数并提供 CLI”。当前模块命名空间实测为 `['auditGuestEvidence', 'combineTargetVerdict', 'verifyFlatManifestDirectory']` 3 个键。已用 Grep 确认 `verifyFlatManifestDirectory` 没有任何外部调用方，去掉 `export` 关键字改为模块内函数即可使命名空间精确等于 2 个导出，不影响 `:89` 内部调用与现有自测。
- 可选防御增强（不违背 `§7.2` 明文，按需采纳）：
  - 第 1 条中顺手断言 `report.installerSha256` 匹配 `/^[0-9a-f]{64}$/`（当前通过与可信 `ready.hashes[target]` 相等间接约束）。
  - 内存记录检查 `g.thresholds` 深等于 `{maxMedianKiB: 983040, maxSingleKiB: 1146880}`（`evaluateMemoryGate` 原样返回含 `thresholds`，`02-plan.md:128,258` 已定义该字段）。
  - `manifest` 条目 `:79` 的 `assert.equal(sha256Hex, entry.sha256)` 实际上已隐式强制了 `entry.sha256` 为 64 位小写 hex，**这里没有问题**，仅说明无需重复担心。
  - 关于 `§7.4` 第 1 条“realpath 不在 `AUDIT-SELF` 自测目录下”：由于 `AUDIT-SELF-00` 又要求 `auditGuestEvidence` 对自测临时 fixture 返回 `passed:true`，二者共用同一函数时不能在内层一刀切拒绝自测目录。合理的职责划分是：内层继续只查扁平普通文件/集合/大小/哈希；由**外层证据回收脚本**对正式 `E/raw-branches/<branch>` 下的 `evidenceDir` 断言 `realpathSync(evidenceDir)` 位于预期拉取根下且不在自测根内。当前代码这样分工是正确的，外层聚合脚本务必落实。

---

### 14. `[建议]` 自测逐用例 `finally` 清理未按字面实现；`packaging-slimming.mjs` 注释位置贴错函数

- `docs/evidence/release-slim-20261225/drivers/run-audit-selftest.mjs:13-17,49-50`：`selftestRoot` 在模块顶层建一次，各用例 fixture 建在子目录下，只通过 `process.on('exit')` 整体删除；`03-tests.md:281` 写“每条用例用 fresh `mkdtemp` fixture，`finally` 删除 fixture 目录”。正常退出（含断言失败后的正常进程退出）实测能删干净，但 SIGKILL 或中途崩溃会留目录，也不符合逐条 `finally` 的字面规则。建议在每个 `test(..., async t => { const root = mkdtempSync(...); try { ... } finally { rmSync(root, {recursive:true, force:true}) } })` 内管理自己的根目录，或至少每条用例 `try/finally` 删除 `f.dir`；同时 `expectJsReject` 开头可按 `03-tests.md:282` 文风补读局部 `report`（纯规范一致性，不影响判定）。若调整 top-level 测试数，注意保持与记录中的 `7` 项口径说明一致；直接在各现有 test 内加 `try/finally` 不改变测试数。
- `scripts/packaging-slimming.mjs:57-60`：原描述 `keepsOptionalPackage` 的两行注释现在贴在 `muslPackageName` 的 JSDoc 上方，连续两个 JSDoc 块连在同一个函数前，读者容易误以为 `muslPackageName` 在判断 `libc` 字段。建议把第 57–58 行注释移到 `:66` `keepsOptionalPackage` 上方（文字可更新为“优先看声明的 libc；未声明时按包名排除 musl 变体”）。纯注释调整，无行为变化。

---

### 15. `[建议]` Windows 下 PDF 探针父子进程极简 `env` 未实测，留意 `SystemRoot`/`TEMP` 兼容性

- **位置**：`scripts/verify-packaged-pdf-synthetic.mjs:155`（Worker `env` 仅 `HOME, TMPDIR, DISABLE_SYSTEM_FONTS_LOAD`）与 `:316`（子进程 `childEnv` 仅 `PATH, HOME, TMPDIR, DISABLE_SYSTEM_FONTS_LOAD, NODE_ENV`）。
- **对照事实**：
  - 生产代码 `desktop/main/novel-import-pdf-client.ts:70` 的 `pdfWorkerEnvironment()` 在构造干净 env 时**专门**转发了 `PATH, SystemRoot, WINDIR, TEMP, TMP, TMPDIR, HOME, USERPROFILE, LOCALAPPDATA, APPDATA`。
  - Node 的 `lib/child_process.js`（见上方源码链接）在自定义 `options.env` 时**不会**自动补 `SystemRoot`；Windows 上 Winsock/部分系统组件的环境展开（如 `%SystemRoot%`）在缺失时可能异常（CPython 也记录过同类问题）。
  - 另一方面，Worker 的极简 3 键 env 与官方 `tests/fixtures/novel-import-pdf-package-probe.cjs:34` **逐字相同**；子进程 5 键 env 与 Mac 上实测通过的 `tests/packaging/novel-import-pdf-package.test.ts:43` **逐字相同**，且这两组值都是 `02-plan.md:301,307` 明文冻结的写法。PDF 引擎已禁网络、禁系统字体并用包内字体/cmap，因此并非必然失败。
- **评估与处理建议**：本机 arm64 已实测通过，Windows 尚未实测。由于值被计划冻结，**不建议审核后直接偏离冻结文本改 env**。建议在 Phase A `package-win` 真实 CI 首跑重点观察 `PDF-SYNTH-WIN`；若出现子进程启动失败、原生模块/字体/套接字相关异常，优先按 `pdfWorkerEnvironment` 的键白名单给 Windows 补传 `SystemRoot`/`WINDIR`/`TEMP`/`TMP` 等非密钥系统变量，并按规则同步修订计划/用例说明后重跑。

---

### 16. `[建议]` PDF 父进程前置 `realpath` 在 `try` 外失败时不写失败 JSON；`cleanupWarning` 与 14 键口径可统一

- **位置**：`scripts/verify-packaged-pdf-synthetic.mjs:253-262` 与 `:348-355`。
- **说明**：
  - `appRoot`、`project`、`scriptRealPath` 的 `realpath` 在 `try`（`:262`）之前执行（这是照抄 `02-plan.md:292` 的前置绑定字面）。若用户传了不存在的 `--app-root`（属合法格式参数、运行期前置失败而非 `parsePdfArgs` 参数格式错误），`main()` 在进 `try` 前 reject，底部 `main().catch` 只设退出码 1，不写 `pdf-synthetic-result.json`。这与 `02-plan.md:314`“若前面任何步骤抛错写失败结果文件”存在轻微张力；正式 `§5.3` CI 路径传入的是已断言存在的 staging `appRoot`，不会触发。若希望所有非参数错误失败都留下失败 JSON，可把 `realpath` 四行移进 `try` 内（先给 `evidence = resolve(options.evidence)`，其余路径在 `try` 内解析并赋值给外层 `let`），保持 `finally` 单次写不变；注意 `appRoot`/`project` 在步骤内使用处改为使用已赋值局部变量。
  - `:351` 若 `tmpWork` 清理失败会给 `resultObj` 加 `cleanupWarning`：成功路径本是 PDFS-U03 精确 14 键对象，此时会变成 15 键。`02-plan.md:314` 明文允许把清理异常合并为 warning 字段加入 `resultObj`，所以当前写法有据可依；只需主代理在本地 PDF 结果复核时知晓“成功且无清理警告时精确 14 键，带清理警告时多 1 个 `cleanupWarning` 键”即可，无需为此改代码。

---

## 4. 已知有意设计/偏差（1–8）逐项独立评估

1. **macOS `closeVisibleWindow` 改用 `swiftc` 临时编译小工具（`release-guest-accept.mjs:543-567`）——认可，可用。**
   - 放弃 `swift -e` 有实测依据（JIT 链接缺 `_OBJC_CLASS_$_NSRunningApplication`），改用编译后 Mach-O 二进制合理。
   - 外部可用性：GitHub 官方 `macos-15` 镜像清单（见上方链接）明确预装 **Xcode Command Line Tools 16.4** 与默认 **Xcode 16.4**（另有多版本 Xcode），`/usr/bin/swiftc` 可用且能链接 AppKit；`macos-15-intel` 同属 GitHub macOS Xcode 镜像体系。编译默认目标架构即宿主架构（arm64 runner 编 arm64，Intel runner 编 x86_64），自编译文件无 quarantine 属性，Apple Silicon 链接器自动 ad-hoc 签名可直接执行。
   - 安全性与清理：临时源文件与二进制都放在 `realpath(tmpdir())` 下独立 `mkdtemp` 目录，`try/finally` 用 `rm({recursive:true, force:true, maxRetries:3})` 清理；编译超时 60s、运行超时 90s，失败/超时均 reject 进入 `ordinary` 失败分支，不会假通过。本机 run3 普通启动实跑以 `{code:0,signal:null}`、`forcedCleanup:false` 退出，验证有效。
   - 小建议（非必须）：该 15 行轮询工具无需 `-O` 优化，去掉 `-O` 可略微缩短冷启动编译时间并降低内存峰值（保留 60s 超时即可）。
2. **`push_orphan_dir() (` 与 `push_orphan_dir()\n(` 折中（`PUSH_FN` / `PUSH_FN_ALT`）——认可，可靠且是当前约束下较干净的解法。**
   - 实测原始 `W/workflows/release-020.yml` 文本中 `'push_orphan_dir() ('` 恰好 1 处，满足 `03-tests.md:106` `indexOf` 计数断言。
   - `test-push-helper.mjs` 用 `/push_orphan_dir\(\)\s*\(/g` 能同时匹配单行与换行两种函数声明；本轮用独立脚本重新提取三份 YAML 的 13 处定义并按同一缩进归一化算法比较，确认 **13/13 函数体逐字节相同**（分布 3 + 5 + 5），且 `check-workflows.mjs` 对全部步骤 `bash -n` 通过。
   - 因为 `03-tests` 对**原始 YAML 文本**要求字面只出现 1 次，同时计划又要求各需要步骤各自定义函数，不可能在原始文本里放 3 个字面 `push_orphan_dir() (`；当前只在 2 个 package job 用换行头并配跨 workflow 函数体等价断言，逻辑自洽、有测试锁定。比用 YAML 锚点或 `eval` 字符串拼接更清晰。
3. **`PUSH-SELF` 只做 2 处替换、保留 `GIT_CONFIG_COUNT` push 行——认可，比替换 push 行更贴近生产路径。**
   - `03-tests.md:107-109` 明文规定只做 URL 与 `mktemp` 两处替换（URL 原串恰 3 处、`mktemp` 原串恰 1 处，测试脚本均硬断言计数）；保留原 `GIT_CONFIG_COUNT=1` push 行意味着被测的 push 命令本身与生产完全一致。`http.https://github.com/.extraheader` 作用域只匹配 `https://github.com/` URL，对本地 bare 路径 push 不生效也不干扰；已有自测日志记录首次 push 退出码 0 且 stderr 为空、提交身份正确、不可变与失败 trap 清理全过。`02-plan.md:542` 旧散文未同步属文档残留，按用例文档与实测处理合理。
4. **`median([5,1,3])` 期望勘误为 `3`——认可。**
   - `median` 契约（`02-plan.md:120`）要求奇数长度升序数值排序取中间元素；`[5,1,3]` 排序为 `[1,3,5]`，中位是 `3`。原 `2` 确为笔误；实现 `median` 未变（`:134-138`），测试改为 `=== 3` 正确。`mid` 内部支持偶数平均供 `tukeyHinges` 半段使用（n=5 时半段长度 2 必须为偶数中位，测试 `{q1:15,median:30,q3:45}` 验证了这一点）。
   - 追溯提醒：`03-tests.md` 文件 SHA 因此变为 `be4f3195...`，请在实施记录中注明相对 `7601ee...` 仅该行勘误。
5. **`input.version` 断言放宽与 gate 失败证据推送/`if: always()` + final 判定——认可，语义闭环。**
   - `02-plan.md:986` 的 `retry-input.json` 示例确实没有 `version` 字段，而 `:634` 的 `verify-input.json` 有 `version: '0.2.0'`；`GATE_CHECK_JS:165` 与 `RETRY_SELECT_JS:755` 允许 `undefined` 或 `'0.2.0'` 与两份示例兼容。主代理构造 `retry-input.json` 时显式写 `version: '0.2.0'` 并在本地硬断言可进一步加强（配合本轮 gate 证据字段修正）。
   - 审核逐路径追踪了 `gate`/`retry-gate` 和 target jobs 的步骤结论：内部 wrapper 总是 `exit 0` 并把真实 rc 写入 `.exit` 文件 → `pushev` 有 `if: always()`，失败时 `outcome` 为 `'failure'` → `upload-artifact` 只备份不影响源文件 → 最后的 `final` 步骤有 `if: always()` 且检查 `PUSHEV_OUTCOME === 'success'`、各 rc 文件为 `'0'`、报告 `passed === true`、清单自洽。GitHub Actions 的 job `conclusion` 在存在失败步骤（`final` 失败，或 `pushev` 失败且 final 也失败）时为 `'failure'`；`always()` 步骤成功不会把先前失败步骤“洗绿”，而本设计中失败时 `final` **必定**失败，因此 `job.conclusion === 'success'` 当且仅当真实核验与证据推送都成功。下游 `needs` + `if` 含 `success()` 保证 gate 失败阻断全部 target、retry-gate 失败阻断全部 retry target。
6. **`PUSH_FN_ALT` 使用范围（`package-win`/`package-linux` 用 ALT，其余用原文）——核对属实。**
   - `gen-workflows.mjs:603` `makeSplitPushStep(..., true)` 只在这两个 job 传 `useAltPushFn = true`；`preflight`、`gate`、`verify`、`retry` 全部传 `PUSH_FN` 原文。函数体规范化一致，符合本轮目的。
7. **新增导出纯函数非冗余核对——通过。**
   - RGA 导出精确为 `03-tests.md:51` 点名的 23 个函数，无多余别名、未导出 `mid`。其中 `parseMeminfo`、`parseProcStatPpid` 在 Linux `/proc` 路径真实调用（`:264,284` 被 `main`/`:659,646` 调用）；`median`/`summarizeSamples` 被 `evaluateMemoryGate` 调用；其余运行期函数均被 `collectOsTree`/`auxExternalNative`/`sharpLazy`/PNG 生成等主流程调用。
   - 纯宿主侧函数 `wfPath`、`qmpKeySequence`、`ppmToPng` 未在 guest 主流程内调用，但在冻结计划中明确声明了宿主真实调用位置：`wfPath` → 宿主轮询器（`02-plan.md:1018`，RGA-U09），`ppmToPng` → 本地 Win11 QMP screendump 转换（`02-plan.md:891`），`qmpKeySequence` → 本地 Win11 QMP send-key（`02-plan.md:79,897`）。`shQuote` 同时被 workflow 的 `RUN_GUEST_WRAPPER_JS`（`:1152-1153` 动态 import）调用。故它们不是测试专用死导出；前提是后续宿主脚本确实按计划 import 复用（当前 `E/drivers/` 尚未写这些宿主脚本，见 §6 提醒）。
   - PDF 导出精确 4 个符号，全部被 `main()` 与测试真实调用；`muslPackageName` 被 `keepsOptionalPackage` 与 Linux 静态门禁调用。
8. **审计器绝对路径静态 import（`audit-guest.mjs:7` 等）——可接受（仅限宿主本地工具）。**
   - `audit-guest.mjs:7` 静态 import 主仓绝对路径的 `release-guest-accept.mjs`，`run-audit-selftest.mjs:9` 同样；`check-workflows.mjs:10` 与 `gen-workflows.mjs:7` 用绝对路径 `require` 主仓 `js-yaml`。
   - 这些文件都在 `E/drivers/` 下，已被 `.gitignore` 的 `docs/evidence/` 规则忽略（实测 `git check-ignore` 命中），不进入 `S`、不进入 `Cb`、不进入安装包；只在固定路径的宿主机离线运行。符合 `03-tests.md:274` “用主仓 `release-guest-accept.mjs` 导出的 `evaluateMemoryGate` 独立重算”的表述。注意正式审计期间保持主仓该文件与冻结 `S` 中版本一致（可在审计前用 `git hash-object` 对比 `S:scripts/release-guest-accept.mjs` blob 哈希做一次性核对）。

---

## 5. 各审核范围项「已核对通过的点」

### 5.1 `electron-builder.config.cjs` 与 `SLIM-U14`

- 顶层新增 `appImage: {compression: 'xz'}`（第 49 行），`appImage` 是 electron-builder v26 schema 的可选合法顶层键，`validateConfiguration(config, debugLogger)` 及去掉 `appImage` 后的 schema 校验均通过（`SLIM-U14` 实测通过）。
- `mac.target ['dmg','zip']`、`win.target ['nsis']`、`linux.target ['AppImage']`、`asar: false`、`dmg` 配置、`electronLanguages` 均未被连带改动；`SLIM-U14` 断言与 `03-tests.md:39-47` 一致，未删改 `SLIM-U01` 等既有断言。
- 对照本地安装的 `app-builder-lib@26.15.3` `AppImageTarget.js:67-95` 与 `appImageUtil.js:48-69`：项目未设 `toolsets.appimage`，默认走 legacy FUSE2 分支，`compression: 'xz'` 原样传给 `mksquashfs -comp xz`，并追加 `-Xdict-size 100% -b 1048576`，满足 `blockSize === 1048576`、`compression === 4`；`:111-117` 把 xz 转 zstd 的分支只在显式配置非 `"0.0.0"` static runtime toolset 时才触发，本项目不触发。
- `SLIM-U14` 在 `packaging-config.test.ts` 顶层测试数为 7（0 skip），与 `TPKG-ARM` 分母更新说明一致。

### 5.2 `scripts/packaging-slimming.mjs` musl 修复

- `muslPackageName` 与 `keepsOptionalPackage` 函数体与 `02-plan.md:56-67` 冻结代码逐字一致。
- 首行 `if (!libcDecision({targetPlatform, hostLibc}).applied) return true` 保证 macOS/Windows、非 glibc 宿主、规则关闭时行为与 703 完全不变；`libc` 非空数组优先于包名（含 `['glibc']` 覆盖 musl 名称、`libc:[]` 回退名称规则、`libc:'musl'` 非数组回退名称规则）均正确。
- 对 `package-lock.json` 全部 musl 条目核对：`@img` 与 `@napi-rs` 相关 musl 包全部命中且无 `libc` 字段；唯一不命中的 arm `musleabihf` 包属 eslint 开发链、不进生产包，不影响目标 Linux x64 发行包。
- 既有 `SLIM-U05` 各断言（`package-slimming.test.ts:236-303`）原样保留并通过；`SLIM-U05b-C` 的 fixture/prune/fresh verify 实测逻辑通过，证明 `skipped` 在 prune 结果中为 musl 路径而 fresh `verifyRuntimeDependencies` 返回 `removed:[]`、`skipped:[]`（`runtime-dependencies.mjs:177` 对已删除目录 `packageAt(..., optional=true)` 返回 `null` 后直接 `continue`，不再计入 `skipped`；顶层与嵌套 skipped 路径均在 `:317` 被 `rm` 删除）。

### 5.3 `scripts/release-guest-accept.mjs`

- 纯函数契约全部与 §3.3.1 及 `RGA-U01..U20` 核对无误：参数解析两种赋值形式、重复/未知/缺值/位置参数、`pairs` 奇数 ≥3、阈值正整数、hex 小写归一、`ci-source-commit` 一致性；`targetSpec` 四映射；`median`/`mid`/`tukeyHinges`/`summarizeSamples` 数值与异常约束；`evaluateMemoryGate` 全部 6 组基线真值表边界（严格 `>`、两条件同时超）、成对差值中位数而非中位数之差、`n=1` 摘要边界；`checkRuntimeIdentity` 固定 8 字段、pid 可选、mac/win 路径 `relative`、Linux `image`/`appDir`/`dirname(execPath)`/`appPath` 公式与 §3.3.3 一致；`/proc` 各解析函数、`encodePngFromRgba` CRC/scanline、`ppmToPng` 注释与头解析、sharp 模块匹配与系统库正对照、自包含 `countSharpCacheEntries`、`sumTreeMetrics`、AppImage ELF/AI\x02/超级块扫描过滤假候选、QMP 键码映射与组合键、`shQuote` 单引号往返与防注入、`wfPath` 一字不差公式。
- 主流程身份预检：平台/架构断言、macOS `sw_vers`/`uname`/`sysctl` 各命令与 arm64/x64 公式、Linux `/etc/os-release`/`uname`/meminfo/`unshare -Ur true`、Windows PowerShell UTF-16LE `-EncodedCommand` 与 `osArchNote` 两种精确字符串；installer realpath/普通文件/流式 SHA-256 与大小；Linux `executableSha256 === installerSha256`、Win 安装器只记录 PE machine 而安装后 exe 硬断言 `0x8664` 及 `resources/app/package.json` version `'0.2.0'`。PE 头解析偏移 60/`PE\0\0`/`machine` 正确（NSIS stub 32 位允许）。
- `launchEnv` 白名单覆盖 PATH/HOME/DISPLAY/XAUTHORITY/XDG/DBUS/SystemRoot 等（大小写不敏感正则保留原 key 名），设置 `SHAKEINK_TEST_ROOT` 并删除 `ELECTRON_RUN_AS_NODE`/`NODE_OPTIONS`/`NODE_PATH`；与 `release-vm-smoke.mjs` 白名单一致。
- `closeVisibleWindow`：Win 用 `-EncodedCommand` 与 `$p.Refresh()`/`MainWindowHandle`/`CloseMainWindow()`（UTF-16LE 编码避免中文/引号代码页问题）；mac `swiftc` 已评估；Linux `WM_PROTOCOLS` ClientMessage 的 `data=(32, [WM_DELETE_WINDOW, 0, 0, 0, 0])` 中第二项 **`0` 是 ICCCM 的 `CurrentTime` 时间戳，写法正确，不应改成 `WM_DELETE_WINDOW` atom**（`data.l[0]` 才是 atom，ICCCM 的 `data.l[1]` 是时间戳；0 = `CurrentTime` 是合法时间戳，且与已在 CI 使用的 `release-vm-smoke.mjs:104-105` 逐字相同）。`xdotool search --onlyvisible --pid` 加 ≥760×580 过滤、2s 稳定等待、`d.sync()` 后退出，事件直接发给窗口 owner（默认 `propagate=False, event_mask=0`），在 `Xvfb + openbox` 下不依赖 WM 转发即可送达 Electron，触发正常退出码 0。
- `collectOsTree`：Linux `/proc` ppid 建树、`smaps_rollup` 汇总 PSS/RSS/privateClean+privateDirty、meminfo swapUsed 计算，返回键与审计器 `checkOsTree` 一致；mac `ps` 建树/RSS 汇总与 `sysctl vm.swapusage` 单位换算正确；Win PowerShell CIM `HashSet[int]` 树遍历、`$rows` 数组与单对象 JSON 兼容处理（`:704` 已处理 `procs` 非数组情况）、`WorkingSet64`/`PrivateMemorySize64`/`FreePhysicalMemory` `[int64]` 在 ConvertTo-Json 下为 JSON 数字、Node 解析后 `sumTreeMetrics` 汇总正确。`sw`/`tryTool` 路径与超时合理。
- `sharpLazy`：`process.report.getReport().sharedObjects` 在 Windows 有真实支持——Node 源码 `GetLoadedLibraries()` 在 `_WIN32` 分支用 `EnumProcessModules` + `GetModuleFileNameW` 收集完整 DLL 路径，故包含 `ntdll.dll`/`kernel32.dll`（满足 >20 系统库正对照）及加载后的 `sharp-win32-x64.node`；sharp 0.34.5 在 Windows 的绑定文件名为 `sharp-win32-x64.node`，在 Linux 为 `sharp-linux-x64.node`（配 libvips），均命中 `findSharpNativeModules` 正则。`module._cache` 由 `process.getBuiltinModule('module')._cache` 读取，`chooseAvatar` 一次性 `dialog.showOpenDialog` 自恢复 wrapper、`restored` 实取变量、40×60 PNG 生成与 draft 断言逻辑正确（本机 run3 已实证 before/after 符合预期）。
- `--lang=ja` 通过 `_electron.launch({args: ['--lang=ja']})` 传递，不触发 `sandboxDisabled` 断言，`locale` 记录 `identity.locale`（不硬编码具体回退值），报告为 `localeFallback` 精确 5 键，符合 `§3.3.7` 与 `§7.2`（后者优先于 `§3.3.6` 散文里的 3 键简写，实现取 5 键正确）。
- `evaluateMemoryGate` 与 `audit_memory_crosscheck.py` 公式完全一致：Python 输出精确 9 键（键序也与规格一致），无基线时 4 个 null/true 映射正确，`0.02` IEEE754 双精度乘法与 `>` 比较一致，`passed` 为真布尔。

### 5.4 `scripts/verify-packaged-pdf-synthetic.mjs`

- `parsePdfArgs` 父/子参数白名单、重复/未知/位置/缺值拒绝、child token `/^[0-9a-f]{16,}$/` 与 `appCopy` 包含 `shakeink-pdf-synth-<token>` 前缀校验均正确；解析失败 `process.exitCode = 2` 且不写结果文件（`PDFS-U04/U05`、`RGA-U19` 实测通过）。
- `isMain` 守卫正确，导入零副作用、顶层只静态 import `node:*`；父进程复制到 `realpath(tmpdir())` 下的隔离 `tmpWork/app`（`verbatimSymlinks: true`），不修改原始 `appRoot`；父进程 `--child` 传 `realpath` 后的 `realCopy`，child 内 `assert.equal(appCopy, options.appCopy)` 成立。
- 资源校验：`recursiveRelativeFiles` 递归 `/` 相对路径并拒绝 symlink；`unexpectedPdfjsFiles` 用递归相对路径而非顶层 `readdir`；逐项 SHA-256 与 ≤12MiB 校验、字体 gzip/解压哈希、LICENSE 固定 SHA 与 README 长度、worker SHA 与 `runtime-dependencies.json` 匹配均符合规格。
- 合成 PDF 2 页参数（`[400,500]`、`StandardFonts.Helvetica`、size 20、`x:20,y:400`、指定 33–34 字符文案）与规格一致；子进程 `createRequire` 从包内加载 `@napi-rs/canvas`，`.node` 原生模块 `realpath` 均在 `appCopy` 内；禁网络 bootstrap、Worker 参数、`diagnosticSeal`、`output`/`code`/`final` 判定、超时时间、墨迹阈值 `ink > 1000` 与 alpha/RGB 条件均与官方 probe 和规格一致。
- 负例①缺 `GBK-EUC-H.bcmap`、负例②写坏内容均断言 `type === 'failed' && code === 'resource-missing'`，`finally` 恢复原名并做恢复后正向 preview；child stdout 只输出一行 JSON 且不写结果 JSON；父进程校验 child `error===undefined`、`status===0`、`signal===null`、`stderr` 为空并解析末行 JSON，成功/失败结果统一在 `finally` 单次写出（除问题 16 提到的 try 前 realpath 边界），最后清理 `tmpWork`（本机实测清理后无残留）。
- `assemblePdfResult` 输入校验完整、返回精确 14 键、`passed` 公式正确；`PDF_LICENSE_SHA256` 常量正确（`PDFS-U02` 对真实字体/manifest 实测通过）。本机真实包 PDF 预演结果 14 键全过、墨迹 `[2903, 2947]` 均远超 1000、两张 PNG 非空。CI 下脚本路径通过 `cwd: ws` 与绝对 `scriptRealPath` 处理，路径无 shell 拼接问题（`spawnSync` 数组传参）。

### 5.5 测试文件

- 4 个测试文件均未使用 `t.skip`/条件 `skip`/`test.todo`，无 `t.test` 子测试嵌套泄漏；独立复跑 TAP 汇总完整，`fail/cancelled/skipped/todo` 全 0，顶层 `ok` 数等于 `tests`。
- 无恒真断言（`assert.ok(true)` 等）或把未执行标通过的写法；异步 rejection 均显式 `await`/`assert.rejects`；RED 轮 29 个新用例全部因断言或 `NOT_IMPLEMENTED` 失败、无 import/语法错误，既有 35 个全过；GREEN 轮 64/64 全过。
- `package-slimming.test.ts` 与 `packaging-config.test.ts` 的既有测试断言未删改（与 703 测试内容及 diff 核对）；`packaging-config.test.ts` 的 `SLIM-U14` 与规格逐条对应。
- 除问题 3（类型错误）与问题 10、11 列出的覆盖/清理偏差点外，其余断言的输入与期望数值经独立复算与规格一致（包括 `RGA-U07` 六行真值表、`RGA-U08`/`U20` 非对称中位差、`RGA-U11` maps/stat 解析、`RGA-U12` sharp 解码逐像素验证、`RGA-U16` 假 `hsqs` 干扰跳过、`RGA-U17` 精确逆映射表无 fallback、`RGA-U18` bash 注入标记不存在）。

### 5.6 宿主工具与生成工作流

- `audit-guest.mjs`：
  - 已正确实现 `checkErrors`、`checkIdentity`（8 键）、`checkExit`、`checkStats`（允许 0 的有限数判断）、三平台 `checkOsTree`（平铺键、正数与非负数区分正确）。
  - §7.4 清单检查覆盖普通目录非 symlink、清单普通对象非数组、key 不含 `/`、`\`、`..` 且非自身、磁盘条目全为普通文件非 symlink/子目录、`diskKeys` 与清单键集合精确相等、`size` 非负整数与字节数一致、SHA-256 实测相等（相等性同时强制了 64 位小写 hex 格式）。
  - §7.2 第 1–6 条中除已指出的 Win `isAbsolute`、默认基线强制与 `sharpLazy` 两个 aux 键外，其余字段、`args` 五值（含 `pairs:5`、960/1120MiB、超时回显）、`ordinary` `forcedCleanup:false`、样本 `forcedCleanup:false` 与 `passed:true`/`s.workingSetKiB === newSamples[k]`/`kind`/`pairIndex`、gate 10 个标量经 `evaluateMemoryGate` 重算逐字段比对 + 显式 `medianOdd`/`max`/差值中位数二次交叉、theme 四必需键 `Object.hasOwn`/`savedTheme` 映射/重开一致/首启 `models`/`novels` 为 0、`localeFallback` 精确 5 键均已落实。会拒绝 `forcedCleanup:true`、错误计数非零、预算/基线超标和阈值/pairs/readyTimeout 参数覆盖。
  - 第 7 条人工看图按规格不在离线脚本内伪造通过；`combineTargetVerdict` 精确实现 `auditResult?.passed === true && job?.conclusion === 'success'` 与对应 `reasons`（两侧均过 `reasons: []`），自测覆盖 5 种真值组合。
  - 关于 `baselineFileSha256` 与 Win `peMachine`：有基线时 `m.baselineFileSha256` 的 64hex 格式及 `!== installerSha256` 已检查（`:186-187`）；`peMachine` 不在 `03-tests.md §7.2` 明文落盘断言清单中（属于 `§7.1`/`pre-checks` 与脚本运行时硬断言），审计器未在 `guest-accept.json` 上杜撰 `peMachine` 字段符合分层规则——外层本地复核应另行核对证据中的 `install-check.json`（见 §6）。
- `audit_memory_crosscheck.py`：只读文件、不写任何文件，正常 stdout 单行 JSON 精确 9 键，公式与 JS 一致（详见 5.3），自测 9 键逐一比对通过。
- `run-audit-selftest.mjs`：覆盖 `AUDIT-SELF-00..06` 全部 ID；`00` 正例 JS/CLI/Python 三方通过；`01` 单变量中位数篡改 JS+CLI 拒绝且 Python `newMedianKiB` 独立证明不同；`02` hash/size 两例；`03` 4 种清单损坏；`04` 额外文件与子目录；`05` job conclusion 三非 success 值与两对照；`06` A/B 两种公式伪造且 Python 对应指定键推翻报告。每个 JS 拒绝用例都跑了对应 CLI 并断言退出码 `1` 与 stdout `passed:false`；fixture 在 `os.tmpdir()`，不写 `release/`。除建议项的逐用例 `finally` 外无功能性缺陷。
- `PUSH-SELF` / `test-push-helper.mjs` 与 `push_orphan_dir`：
  - 函数为子 shell 体 `(...)`，无 `local`，`set -u`/`set -o pipefail`、显式 `|| exit 1`、trap 单引号延迟取 `$tmpd` 清理、前置 `find "$stage" -type f -print`、author/committer 固定 `github-actions[bot]` noreply、无 `git remote add`/无 `--force`/无 `+` refspec、`GIT_CONFIG_VALUE_0` 恰 1 处且含 `"Authorization: Bearer $GH_TOKEN"`、`[ -z "$existing" ] || exit 1` 不可变检查、非 `release-020-` 前缀退出 2、推后 `ls-remote` 比对 `local_sha`。
  - 提取起始串计数 1、闭合行 `/^\s*\)\s*$/m`、URL 3 处与 mktemp 1 处替换计数断言、`bash -n`、PUSH-SELF-01..05 本地 bare 测试覆盖符合 `03-tests.md §4.1`；已有日志全过，13 处函数体规范化相同经本轮独立重算确认。
- `check-workflows.mjs` 与三份 YAML 静态项：
  - 文件集合、job 集合、`on.push.branches`、三个触发标记互不包含、`name`/`if`/`needs` DAG 无环与引用、`permissions` 形状与 write job 集合、`runs-on` 全部映射、retry 8 个 `$GITHUB_OUTPUT` 行格式与下划线键引用、`uses` 40hex 及四个钉死 SHA、`setup-node` 在一切 node/npm 前、Phase A Windows autocrlf 在 checkout 前（checkout 后 `git config core.autocrlf false && git diff --quiet`）、sparse checkout 各项与基线 checkout `5f029f9`/`baseline-src` 均符合 `§4.2`；`check-workflows.mjs` 中 `job['runs-on']` 与权限检查笔误已修好（本轮实跑通过）。
  - 所有 `run` step 均有 `shell: bash`、`bash -n` 与 heredoc body 的 `node --check`/`bash -n` 通过；heredoc 只用于 `cat > *.mjs` / `*.sh`，无 `./scripts/` 相对 import；`run` 中无 `secrets.` 插值，`GH_TOKEN` 只经 env 传 `GITHUB_TOKEN`。
- `package-win` / `package-linux` 与 `pkgCheckJs`（除两个阻断缺陷外）：
  - job env、`timeout-minutes`、构建命令链（`npm ci` → `node node_modules/electron/install.js` → `npm run generate:test` → `npm run package`）正确：`package` 脚本自身含 `verify-macos-release --preflight` + `npm run build`（`generate`/`build:ui`/`build:desktop`），`package-desktop.mjs` 内再跑 `preparePackageResources` 与 `afterPack` 裁剪/验包，所以资源齐全。staging 前缀为 `local-x64-`（`releaseMode` 对 win/linux 返回 `'windows'`/`'linux'`，`signing` 为 null），静态报告名 `package-static-win32-x64.json`/`package-static-linux-x64.json` 与 `package-desktop.mjs:56` 实际写出一致。
  - `LOCALES-EXACT`（静态 `.kept` 与 fresh `verifyPackagedLocales(stageDir/win-unpacked 或 linux-unpacked, 'win32'|'linux')` 均 `['en-US.pak','zh-CN.pak']`）、`PRUNE-COMPILER-PDF` 字节路径 `runtimeDependencies.prunedFiles`（本地实测 77.8MB > 70MiB）与 `verifyProjectResources` 正向、`DEPS-CLOSURE-FINAL` fresh `removed`/`skipped` 与 `verifyPackagedDependencies` 各字段断言（含 `queryResult === 42`、`compilerWasmMagic`、`sharp` 尺寸）均与真实脚本返回结构匹配。plain Node 24 可直接 import `inspect-packaged-app.mjs`（内置 type stripping 可处理 `.ts` 的 `database-seed.ts`），只有无害 stderr warning，不影响 `static-check.log` 门禁。
  - Linux `musl` 顶层去重计算、`removedPackages` 对应字节求和 ≥40MiB、`@img`/`@napi-rs` 目录名不含 musl 且 `muslPackageName` 不命中、`evaluateAppImageXzHeader` 读前 4MiB 断言 xz/1MiB、`slimming-static.json` 与静态 JSON/PDF 证据复制进 `build-info` 而不进 `candidate` 的结构均正确（修好 `build/` 的 mkdir 后，三个负例①②③都会真实被 `verifyProjectResources` 拒绝；负例①②文件名/保留集已核实无误判）。
  - `collect`（`BUILD_COMMIT` env 传入）与 `CANDIDATE_CHECK_JS`（`EXPECTED_COMMIT` env 比较、两文件精确集合、`target`/`version`/sha256/size）匹配 `release-vm-artifact.mjs` 行为。40 MiB 分片、`part-%03d` 连续编号、≤40MiB 自检、SHA-256/size/`SHA256SUMS.txt` 一致性、orphan 分支名与根四键集合（`SPLIT_STAGE_JS:292`）均正确；installer 副本放在 `$TMPROOT` 根外于 `STAGE` 的位置，不会混进 `stageOut`。
- `upload-artifact`/`download-artifact` 与 `gate`/`retry-gate`：
  - `upload-artifact` 参数（`compression-level: 0`、`retention-days: 7`、`if-no-files-found: error`）符合包产物规格；证据备份 artifact `if: always()` 且名称在各 run 内唯一。
  - `download-artifact` 传了跨 run 必需的 `run-id`、`github-token`、`repository`，job 权限含 `actions: read` 足够跨 run 下载 artifact；`continue-on-error: true` 配合 `DL_OUTCOME` 在 pre 与 run wrapper 双重检查、final 检查阻断假通过，逻辑正确。
  - `gate`/`retry-gate` 的输入 schema/哈希/names/大小校验、producer run `id/head_sha/status/conclusion/path` 与两个 package job 检查、DMG 连续分片拼接/shasum/`hashes`/`sizes`/`koly` 尾标检查、immutable evidence 分支名（含 retry `ROUND` 格式 bash 正则二次校验）、manifest 自排除与本地复核公式均正确（除问题 6 的落盘键名/文件名/`completed_at` 检查项）。
- `pre-checks` 四平台与 `run` wrapper：
  - Mac `req` 字符串逐字等于规格（首字符 `=`），`codesign -R`（数组参数传 req）、`stapler validate`、`spctl -a -t open --context context:primary-signature`、`hdiutil attach -readonly -nobrowse -noautoopen -mountpoint`、`ditto`、`finally` 中按 `mounted` 标记 `hdiutil detach`、app 的 `--deep --strict`/`stapler`/`spctl -a -t execute`/`lipo -verify_arch` 及 `-archs` 核对、基线 DMG 分片重组与固定完整 SHA 核对及验签挂载流程均正确；基线提交 `5f029f9` 的分片与 `SHA256SUMS.txt` 实测与脚本完全兼容。`paths.json`、`artifact.json`、输入副本字段与文件名符合规格。
  - Win `DL_OUTCOME` 断言、`release-vm-artifact.mjs verify` 的 cwd/env（`BUILD_COMMIT`/`EXPECTED_SHA256`）正确；`installDir` 预先不存在断言；PowerShell `Start-Process` 的 `-EncodedCommand` 字符串拼接中 installer 与 installDir 路径均断言不含 `'` 且不含空格（`RUNNER_TEMP`），`@('/S', "/D=...")` 参数顺序正确（`/D` 在最后）且 `exit $p.ExitCode`；stdout 最后一行解析为整数 `installExitCode` 并断言 0；安装后 exe 中文名、`version`、递归 `fileCount`、`peMachine 0x8664` 与 `install-check.json`/`paths.json` 字段符合规格。
  - Linux `apt-get` 包名全部适用于 `ubuntu-22.04`（`libasound2` 非 t64、`libfuse2`、`libgtk-3-0`、`libnotify4`、`python3-xlib`、`openbox`、`xvfb`、`xauth` 等均存在），用 `sudo env DEBIAN_FRONTEND=noninteractive apt-get ...` 保留环境变量；`unshare -Ur true` 以普通 runner 执行；AppImage 复制到 `$RUNNER_TEMP/run-image/ShakeInk.AppImage` 并 `chmod 755`、哈希核对，`--installer` 用 candidate 原件、`--executable` 用运行副本（同字节保证 `executableSha256 === installerSha256` 与 `APPIMAGE === launchPath`）设计自洽。
  - `run` wrapper 传齐 7 个必填参数 + `--ci-source-commit`，Mac 追加 `--baseline-executable`，不传 `--pairs`/阈值/`--ready-timeout-ms` 覆盖；`pre-check.exit` 或 `DL_OUTCOME` 失败时不覆盖已有报告并写 `guest-run.exit = 1`；`guest-run.log` 同时写文件并打印 stdout；Linux `shQuote` 逐参数单引号转义、`xvfb-run` 传 `DISPLAY` 给内层 bash/openbox/node、末尾保留 node 真实 rc 并清理 openbox 的脚本结构正确；`evidence/` 下所有写入物均扁平在根（无子目录，与 review RB5 列表一致）。
  - `retry-select` 白名单（含 `runners` 键必须属于 `targets` 且值在白名单）、`targets` 非空无重复子集、round `r[2-9][0-9]*`、8 个非空安全值、`$RUNNER_TEMP/retry-outputs.json` + 8 个简单变量 + 8 行字面 `echo` 均符合规格。四个 `retry-*` 的 `if`/`runs-on` 下划线 output 键引用全部正确（本轮 YAML 解析逐项核对）。
- 提交拓扑与工作流文件隔离（对照规格静态核对）：`WORKFLOW_DIFF_PATHS` 对应的 4 个路径在仓库 `HEAD` 中确实存在前两个旧 workflow，删除 `release-020-target.yml`、覆盖 `release-020.yml`、新增 verify/retry 后分支上恰这 3 个 workflow；无其他 workflow 监听 `build/0.2.0-vm`；生成 YAML 中所有 checkout 均 `ref: ${{ github.sha }}`（基线 checkout 固定 `5f029f9`），无 `ref: S`；`push_orphan_dir` 不可变规则保证同名分支不会被覆盖。

---

## 6. 修复后复验顺序与主代理后续门禁提醒

### 6.1 本轮问题修复后的必做复验顺序

1. 修改主仓源码/测试与 `E/drivers/`、`E/drivers/gen-workflows.mjs`（不要只手改 `W/workflows`），按规格将主仓改动文件同步到 `W/test-new` 对应路径。
2. 在 `W/test-new` 用 Node 24 重跑 7 个定向测试文件，显式 `--test-reporter=tap`：断言 `fail === 0`、`cancelled === 0`、`skipped === 0`、`pass === tests`，且检查无新增嵌套 `not ok`；确认修复后 `os.tmpdir()` 不再新增 `not-token-dir-*`/`pdf-guard-*`。
3. 重跑 `tsc --noEmit`（或等价的内存 `noEmit` 检查）：确认 4 个指定测试文件诊断数为 `0`（问题 3 修后本批应 0 诊断，只剩既有 D 类 `CloseOwner` 等基线差集口径内项）。
4. 重跑 `node E/drivers/gen-workflows.mjs` 生成 `W/workflows`，随后：
   - `node E/drivers/check-workflows.mjs /tmp/shakeink-slim-release-20261225/workflows`（退出码 0）；
   - 主代理执行 `node E/drivers/test-push-helper.mjs`（PUSH-SELF，审核者因纪律未跑 git push），确认 `passed:true` 与 13 处函数体一致；
   - 核对 `release-020.yml` 原始文本 `'push_orphan_dir() ('` 仍恰 1 处。
5. 重跑 `node E/drivers/run-audit-selftest.mjs`（7 项全过）；并用审核报告 §2.2 第 7 条同款临时 fixture 补测三点：
   - Windows `C:\...` 合法 `launchPath` 在 macOS 宿主审计返回 `passed:true`（同时确认 `C:foo` 相对盘符路径返回 `false`）；
   - Mac `baselineSamples:null` 默认调用与 CLI 均拒绝（退出码 1），带基线正例通过；
   - CLI 传 `--bogus value`、重复 flag、非法 `--target` 均退出码 `2`。
6. 在 `W/test-new` 重跑 `verifyCommandCatalogs` 预检后，再按计划 §4.1 构造 `S`（16 项 `newFiles` 白名单已实测当前精确匹配，若未新增非 docs 未跟踪文件则仍相等）；同步记录 `03-tests.md` 勘误后的 SHA 与修复处置表到 `04-implementation.md`/`04-code-review.md` 处置栏。之后按计划串行跑阶段 2 `reg-new`/`reg-base` 全量回归。

### 6.2 不在当前文件内、但必须由后续宿主脚本/外层复核落实的事项（非本轮代码误报）

以下属于 `audit-guest.mjs` 按 `03-tests.md:274` 明文职责之外或尚未编写的宿主层工作，主代理在写后续驱动时务必补齐，避免验收链条断环：

- **宿主脚本补齐与纯函数复用**：当前 `E/drivers/` 只有本轮 6 个文件，尚无 `gh-poll.mjs`、本地 Win11 QMP 分阶段驱动、证据回收/聚合脚本。推送/验收前按 `02-plan.md §5.6/§7` 编写，并硬保证：
  - `gh-poll.mjs` 从绝对路径 import RGA 的 `wfPath`（RGA-U09，不另写 `split('@')` 分叉）；按 `head_sha` + `wfPath` 双匹配 run；严格执行 ≥20s 串行间隔、ETag/`If-None-Match`、1 小时滑动窗口 ≤50 非 304 请求节流（`E/api-budget-state.json` 持久化）。
  - 本地 Win11 QMP 驱动 import 复用 `qmpKeySequence` 与 `ppmToPng`；本地 Win11 若预存 `$LOCALAPPDATA\ShakeInk\玄印写作.exe` 且 version 0.2.0（非新安装目录）必须传 `--baseline-executable`，并把判断结果如实写入报告。
- **必须真实调用 `combineTargetVerdict` 与 jobs API 交叉核验**：当前 `combineTargetVerdict` 只有定义和自测调用。外层聚合每个目标通过时必须同时满足 `combineTargetVerdict(auditResult, job).passed === true` 和 `03-tests.md §7.3/§7.2` 的服务端条件：
  - jobs API 时间顺序：producer `package-*` `completed_at` max ≤ `gate.started_at`；`gate` `conclusion === 'success'` 且 `gate.completed_at` ≤ 每个通过目标 job 的 `started_at`；`run.created_at` > `readyAt`（`gate.started_at >= readyAt`）；retry `created_at` 同时 > `readyAt` 与 > 首轮 run `created_at`，`retry-gate.completed_at` ≤ 各选中目标 job `started_at`。
  - `runner_id` 非空、job `status === 'completed'`、runner `labels` 含预期 label（首轮四个固定 label；retry 在对应白名单 label 内）；非 retry `targets` 的 job 预期 `conclusion === 'skipped'` 并如实记录不计通过。
  - 分支身份：远端分支 ref SHA、提交 author/committer 四元组精确为 `github-actions[bot]` noreply、导出后再次 `ls-remote` SHA 不变；`E/raw-branches/<branch>` 的 realpath 在预期目录且不在自测根。
  - `ready.json.packageCommit === Cb`、`report.sourceCommit === input.packageCommit === Cb`；传给 `auditGuestEvidence` 的 `input` 建议直接读取该证据目录内的 `verify-input.json`/`retry-input.json`（已由 manifest 保护），并在本地断言它与 `verify-input`/`retry-input` 外部副本及 `ready.json.hashes/sizes` 深等（补验 `retry-input.hashes` 必须等于首轮 `ready.hashes`）。
- **`gate` 证据复核**：`gate`/`retry-gate` 分支也要先过 §7.4 扁平清单（用 `verifyFlatManifestDirectory` 或外层等价逻辑），再核对 `producer-gate.json` 的 run 状态/`head_sha`/`conclusion`/`producersCompletedAtMax` 与本地 jobs API 一致、`mac-dmg-check.json` 两架构 sha256/size 与 `ready.json` 及证据内输入 `hashes/sizes` 一致（按问题 6 修复后的统一字段读取）。
- **非 guest-accept JSON 的证据字段核对**：目标证据内的 `install-check.json`（Win `installExitCode === 0`、`peMachine === 0x8664`；Linux `installerSha256` 与 `usernsOk`）、`os-info.json`（Win `osArchNote` 按 `OsArchitecture`/`CsSystemType` 是否含 ARM64 精确二选一，mac/Linux 为 `null`；CPU/内存 GiB 记录进报告）以及 pre-checks 的 `os-pre-check.json`、`release-vm-artifact` 日志需在本地报告中核对留痕。
- **第 7 条人工视觉门禁**：离线 JSON 审计与 job `success` 都不能替代第 7 条。必须对首轮通过（以及补验通过对应轮次）的每个 VM 用 `ReadMediaFile` 逐张打开 `vm-first.png`/`vm-reopen.png` 原图，核对中文真实界面、`vm-first` 勾选 radio 与 `savedTheme`（`ink`→玄墨、`paper`→宣纸）一致、`vm-reopen` 同主题且无报错页，把每张路径、SHA-256 前 12 位、观察描述写入 `05-verification.md` 并生成检查 `comparison.png`；只有完成这些之后才允许把该目标计入 `packageAcceptancePassed`。

---

## 第 1 轮审核处置表（主代理填写，修复后均已实测复验）

| 编号 | 严重度 | 处置 | 修复与验证证据 |
|---|---|---|---|
| #1 `static-check.log` 被 `rmSync` 删除 | 阻断 | 采纳修复 | `gen-workflows.mjs` `pkgCheckJs` 去掉 `fs.rmSync(buildInfo, ...)` 仅保留 `mkdirSync`；已重新生成 `W/workflows` 并过 `check-workflows.mjs`（`E/tdd/rel-yml-check.log`）。 |
| #2 负例③ `pdfjs-dist/build/` 父目录不存在致 `ENOENT` | 阻断 | 采纳修复 | 负例③变异前加 `fs.mkdirSync(path.dirname(p), {recursive: true})` 后写 `build/pdf.mjs`，使拒绝发生在 `assert.rejects` 的 `verifyProjectResources` 内；已重新生成 YAML 并过静态语法检查。 |
| #3 两个新测试文件 3 处 `TS2769` | 阻断 | 采纳修复 | 按建议用 `as unknown as NodeJS.ProcessEnv`（运行时 env 键集合不变）修复 `release-guest-accept.test.ts` 与 `packaged-pdf-synthetic.test.ts`。复跑 `tsc`：`tsc-main-after-review1.log` 与 `tsc-foundation-after-review1.log` 中本批文件 0 诊断，全仓仅剩已知 D 类 `root-maintenance-main-review.test.ts` 的 `CloseOwner` `TS2304`。 |
| #4 审计器在 macOS 用 POSIX `isAbsolute` 判 Windows `launchPath` | 严重 | 采纳修复 | `audit-guest.mjs` 改为按目标平台 `target === 'win-x64' ? win32.isAbsolute(...) : posix.isAbsolute(...)`。补充自测 `EXTRA-AUDIT-01` 实证合法 `C:\...` 路径 `auditGuestEvidence` 与 CLI 均通过、盘符相对 `C:foo` 拒绝（`E/tdd/audit-extra-selftest.log`）。 |
| #5 Mac 强制基线在默认审计与 CLI 下可绕过 | 严重 | 采纳修复 | `mustHaveBaseline = requireBaseline || target === 'mac-arm64' || target === 'mac-x64'`；CLI 新增布尔 `--require-baseline` 与 `--expected-ready-timeout-ms` 严格整数校验并传给 `auditGuestEvidence`。`EXTRA-AUDIT-02` 实证 Mac 无基线默认与 CLI 均失败、带基线通过、本地 TCG `180000` + `--require-baseline` 组合校验正确。 |
| #6 gate 证据文件名/字段名与 §7.3 不一致、`completed_at` 漏检 | 一般 | 采纳修复 | `GATE_CHECK_JS` 输入副本按输入 basename 落盘（`verify-input.json`/`retry-input.json`）；`producer-gate.json` 改 `id: run.id` 并补 `completed_at` 可解析且 `<= Date.now()`；`mac-dmg-check.json` 改为 `{passed: true, ...macResults}`（`macCheck[target]` 平铺键）。 |
| #7 RGA 失败路径遗留 Electron / `launchReady` 丢句柄 / 早退 Promise 未处理 | 一般 | 采纳修复并补实测 | 所有 `once(child,'exit')` 立即挂 `.catch(()=>{})`；新增 `closeAndReapHandle`（仅未退出时 SIGKILL + 5s bounded `app.close`），`launchReady` 内部 `try/catch` 清理后 rethrow，`theme`/`sharp`/`locale` 用 `liveHandles` 在 `finally` 先清理句柄再删临时目录；`ordinary` 用 `Promise.race([waitMarker(), earlyExitOrError])` 并以 `stopMarkerPoll` 标志在 `finally` 终止落败轮询（消除落败分支 `sleep` 定时器保活）。实测：故障注入主题阶段抛错（`fault-tests/evA`）报告 `passed:false/step:'theme'`、`cleanupWarnings:[]`、进程退出码 1 且不挂起、无残留 Electron；子进程立即 `exit 7` 时 `evB2` 报告 1 秒内落盘退出（修复前落败轮询导致 90s 才退出）。 |
| #8 `guest-accept.json` 外层二次覆盖写 / 初始化在 `try` 外 | 一般 | 采纳修复 | `await mkdir(evidence)` 移入 `main` 内部 `try`；参数合法后报告只在内部 `finally` 单次写；底部守卫改为 `main().catch(() => { process.exitCode = process.exitCode \|\| 1 })` 不再写文件；同时将 `isMain` 改为基于 `realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])` 的 `isDirectRun`（修复 `/tmp` → `/private/tmp` 符号链接路径下直接执行脚本静默不运行的真实隐患，`verify-packaged-pdf-synthetic.mjs` 同步采用）。`RGA-U19` 与 `PDFS-U04/U05` 均通过（`green-round5.tap`）。 |
| #9 审计器 CLI 解析不严、`sharpLazy` 键检查漏项 | 一般 | 采纳修复 | 重写 `runCli` 严格白名单（值 flag 5 个、布尔 flag `require-baseline`，支持 `--k v` 与 `--k=v`，拒绝未知/重复/缺值/位置参数，`target` 白名单预检，超时 `/^\d+$/` 安全正整数预检，非法参数退出码 2 输出单行 JSON `passed:false`）；`sharpLazy` 断言 9 个必需自有键、`Array.isArray(s.after.sharpMatches)`。`EXTRA-AUDIT-03/04` 全过。 |
| #10 4 处单测断言低于规格 | 一般 | 采纳修复 | ① `SLIM-U05b-B` glibc 3 包补齐 5 种 ctx 断言，`makeMeta` 写 `{name: pkgPath, ...entry, optional: true, ...extra}`；② `RGA-U14` 改为 `linux.slice(0, 19).concat(['/lib/x86_64-linux-gnu/libc.so.6'])` 并断言长度 20 且返回 false；③ `PDFS-U03` 补齐全部字段非类型/非有限值/布尔非布尔的 `assert.throws`；④ `RGA-U19` 在每次 import 与无参运行后断言 `readdirSync(cleanTmp)` 为 `[]`。`green-round5.tap` 64/64 全过（另修轮询后单文件 20/20 复过 `rga-test-after-poll-fix.tap`）。 |
| #11 `PDFS-U05` 泄漏 `wrongPath`/`tmpHome` | 一般 | 采纳修复 | `tmpHome` 与 `wrongPath` 移入外层单一 `root` mkdtemp 子目录，统一由外层 `finally` 删除，删除内层 `rm(tmpHome)`；实测跑后 `os.tmpdir()` 无 `pdf-guard-*`/`not-token-dir-*` 新增残留。 |
| #12 `check-workflows.mjs` 3 处静态盲区 | 一般 | 采纳修复 | ① `needs.` 扫描移出 `runs-on` 类型判断（各自判字符串）；② 每行全局 `markerReGlobal` 计数，断言起始行恰 1 个标记且总数等于块数；③ `retry-select` 含 `$GITHUB_OUTPUT` 行数硬断言为 8。重跑 `rel-yml-check.log` 全过。 |
| #13 审计器多导出 1 函数 + 防御断言 | 建议 | 采纳 | `verifyFlatManifestDirectory` 去掉 `export`（模块导出精确 2 个函数）；补 `installerSha256` 64 hex 正则与 `g.thresholds` 深等断言。外层聚合脚本将另行落实 `realpath` 目录归属、jobs API 时间顺序、`runner_id`/labels 与非目标 `skipped` 核对。 |
| #14 自测逐用例清理与注释位置 | 建议 | 采纳 | `run-audit-selftest.mjs` 去掉全局 `selftestRoot` 与 `process.on('exit')`，每个 fixture 独立 `mkdtempSync` 并由各 `test` 内 `try/finally` 删除（保持 7 个测试 ID 不变，`audit-selftest-r3.log` 7/7 通过）；`packaging-slimming.mjs` 注释移到 `keepsOptionalPackage` 上方并更新描述。 |
| #15 Windows PDF 极简 env 未实测 | 建议 | 维持冻结值并重点观察 | 按建议不偏离冻结 env 文本；Phase A `package-win` 首跑重点核查 `PDF-SYNTH-WIN` 结果与 `static-check.log`，若出现系统 env 缺失导致异常再按审核建议同步修订计划后用新批次处理。 |
| #16 PDF 前置 `realpath` 在 `try` 外与 `cleanupWarning` 键 | 建议 | 不改代码，记录口径 | 前置 `realpath` 按 `02-plan.md:292` 冻结绑定保留（CI 调用前 `pkgCheckJs` 已断言 `appRoot` 存在）；成功且无清理警告时结果精确 14 键，极端清理失败时按 `02-plan.md:314` 多 1 个 `cleanupWarning` 键，本地复核将按此口径处理。 |

补充说明（§4.1–§4.8 已知偏差）：审核代理已逐项独立评估并认可 8 项设计/偏差（含 `swiftc` 可用性、`PUSH_FN_ALT` 等价性、2 处替换、勘误后 `03-tests.md` SHA-256 = `be4f31953432781cd9c4c5aa57bb5d4bec2ffc7359fa82d5204829430787610b`、`input.version` 处理、23 个 RGA 导出非冗余、宿主工具绝对路径 import 可接受）。

---

## 第 2 轮复审报告原文（同一独立审核子代理 `agent-2` 复审）

以下为第 2 轮独立复审返回的报告原文（未删改）：

**通过**

# 玄印写作 0.2.0 瘦身发行包重打包 — 独立代码审核报告（第 2 轮复审）

## 1. 复审结论

第 1 轮报告中的 **3 个 `阻断`、2 个 `严重`、7 个涉及代码/测试/工作流的 `一般`** 全部在真实源码、`E/drivers/` 与重新生成的三份 `W/workflows/*.yml` 中修复，并经本轮独立复跑/实证确认；#13、#14 两项 `建议` 已采纳且核实有效；#15、#16 按冻结规格维持原值的处置理由成立。未发现任何 `阻断`、`严重` 或会导致错误验收结论/阶段门禁必失败的新 `一般` 问题。

仅有 **3 条可选的非阻断 `建议`**（见 §5），均不影响当前任何真实调用链、验收结论或阶段门禁，可判本轮代码审核 **通过**。

审核纪律与仓库状态核验：

- 未修改任何项目/工作流文件，未打包构建，未执行任何 `git push`，未启动 QEMU/VM，未读取 `.env`/密钥，未写外网接口，未重跑含本地 `git push` 的 `test-push-helper.mjs`（按要求只读核对其最新日志）。
- 主仓 `HEAD` 仍为 `9a3ffe05c915190204f893b2a4a7206a97df4eac`；审核结束后 `git status --porcelain=v1 | wc -l` 仍为 **103**，`release/` 仍为空目录，`git ls-files --others --exclude-standard` 非 `docs/` 文件仍为 **16** 个（与 `S` 白名单一致）。
- 所有临时 fixture 均在 `os.tmpdir()` 或 `/tmp` 专用目录创建并在 `finally`/命令末尾删除；最终复查 `os.tmpdir()` 无 `r2-*`、`audit-self-root-*`、`audit-extra-*`、`pdf-guard-*`、`not-token-dir-*`、`shakeink-guest-*` 等审核残留目录。

---

## 2. 本轮实际运行的验证命令与关键输出摘要

所有 `node` 命令均使用 `$HOME/.nvm/versions/node/v24.18.0/bin/node`（Node v24.18.0）。测试只在隔离树 `/tmp/shakeink-slim-release-20261225/test-new`（下文简称 `W/test-new`）运行，未在主仓跑测试。

### 2.1 同步、mtime、规格哈希与边界检查

- 主仓与 `W/test-new` 对 12 个相关文件（配置、4 个 `scripts/*.mjs` 被测脚本及依赖脚本、4 个测试文件等）逐个 `diff -q` → 全部输出 `SAME`（逐字节一致）。
- mtime 先后关系核对（`stat -f '%m %Sm %N'`）：
  - `gen-workflows.mjs`、`check-workflows.mjs`、`audit-guest.mjs` mtime 均为 `10:44:34`；
  - 三份生成 YAML mtime 均为 `10:46:17`（晚于生成器）；
  - `rel-yml-check.log` mtime `10:46:19`、`push-helper-selftest.log` mtime `10:46:20`（均晚于 YAML 生成）；
  - `scripts/release-guest-accept.mjs` 最终 mtime `10:49:36`；`rga-test-after-poll-fix.tap` `10:49:37`，`green-round6.tap` `10:50:08`（晚于最终 RGA 脚本），`tsc-main-final-s1.log` `10:50:17`（晚于 `green-round6`）。确认 `green-round6` 与最终 `tsc` 日志都是在最终代码下运行的。
- 规格 SHA-256（`shasum -a 256`）：
  - `02-plan.md` = `3b13ea97e65aeda9b663799f2635c1e9a6b5b4aebd4457e6401714a4f282884e`（未变）；
  - `03-tests.md` = `be4f31953432781cd9c4c5aa57bb5d4bec2ffc7359fa82d5204829430787610b`（第 1 轮勘误后值，未再变）。
- 语法检查：对 8 个改动的 `.mjs`（2 个被测脚本、`packaging-slimming.mjs`、`audit-guest.mjs`、`gen-workflows.mjs`、`check-workflows.mjs`、两个自测脚本）运行 `node --check` → 全部 `syntax OK`。

### 2.2 独立复跑定向单测（TAP）

命令（cwd = `W/test-new`，`set -o pipefail`，stdout/stderr 经管道送入只读 Node 解析器，不落盘）：

```bash
node --import tsx --test --test-reporter=tap \
  tests/unit/package-slimming.test.ts tests/unit/sharp-lazy-loading.test.ts \
  tests/unit/scene-image-decode.test.ts tests/unit/benchmark-script.test.ts \
  tests/unit/release-guest-accept.test.ts tests/unit/packaged-pdf-synthetic.test.ts \
  tests/unit/packaging-config.test.ts
```

结果：

- 汇总 `{"tests":64,"pass":64,"fail":0,"cancelled":0,"skipped":0,"todo":0}`；
- 顶层 `ok` 64 行、顶层 `not ok` 0 行、嵌套 `not ok` 0 行。
- 只读解析 `green-round6.tap` 得到相同汇总（`64/64`、顶层 `not ok` 0）。

### 2.3 独立复跑两组审计自测（TAP）

命令：

```bash
node --test --test-reporter=tap \
  docs/evidence/release-slim-20261225/drivers/run-audit-selftest.mjs \
  docs/evidence/release-slim-20261225/drivers/run-audit-extra-selftest.mjs
```

结果：

- 汇总 `{"tests":11,"pass":11,"fail":0,"cancelled":0,"skipped":0,"todo":0}`，顶层 `ok` 11、顶层 `not ok` 0。
- 通过名称恰为 `AUDIT-SELF-00..06`（7 项）与 `EXTRA-AUDIT-01..04`（4 项）。
- 运行后 `os.tmpdir()` 中匹配 `^(audit-self-root-|audit-extra-)` 的目录为 `[]`（逐用例 `try/finally` 清理真实生效）。

### 2.4 静态 workflow 检查、PUSH-SELF 日志与生成器字节一致性

- 实跑 `node docs/evidence/release-slim-20261225/drivers/check-workflows.mjs /tmp/shakeink-slim-release-20261225/workflows` → 6 组全部 `PASS`，末行 `{"passed":true,"checks":6,...}`，退出码 0。
- 只读核对 `E/tdd/push-helper-selftest.log`：PUSH-SELF-01..05 全部 `PASS`，末尾 JSON `{"passed":true,"checks":["PUSH-SELF-01","PUSH-SELF-02","PUSH-SELF-03","PUSH-SELF-04","PUSH-SELF-05"],"totalFunctionBlocksVerifiedIdentical":13}`；mtime 晚于最新三份 YAML。
- 用 `data:` ESM 模块替换 `gen-workflows.mjs` 的 `node:fs` 导入、把 `writeFileSync` 捕获到内存对象后 `import()` 执行（纯内存、不写磁盘）：
  - 三份生成内容与磁盘 YAML **逐字节相等**（`byte-identical to in-memory generator: true` × 3），证明磁盘 YAML 确实由当前生成器产生且无手工漂移。
  - 独立解析核对：原始 `release-020.yml` 中 `'push_orphan_dir() ('` 恰 1 处；三份文件共 13 处 `push_orphan_dir`（3+5+5）规范化后全部相同；同行多 heredoc 标记行数 0；`run` 含 `secrets.` 次数 0；`retry-select` 含 `$GITHUB_OUTPUT` 行数 8。

### 2.5 内存 `tsc` 全 Program 诊断

在 `W/test-new` 用 TypeScript Compiler API（`ts.createProgram`，`noEmit: true, incremental: false`，不写任何文件/缓存）分别检查两个 tsconfig：

- `tsconfig.json`：总诊断 `1`，本批指定 4 个测试文件诊断 `0`；唯一诊断是 `tests/unit/root-maintenance-main-review.test.ts` 的 `TS2304`（`CloseOwner`）。
- `tsconfig.foundation.json`：总诊断 `1`，本批指定 4 个测试文件诊断 `0`；同样只有 `TS2304`。
- 与 `tsc-main-final-s1.log`（仅 `npm` 头 + 1 行 `error TS2304 CloseOwner`）和 `tsc-foundation-final-s1.log`（同样仅 1 行 `error TS2304 CloseOwner`）一致。因此两个命令的 `newOnlyTs` 均不会引入本批新增签名，满足 `REG-TS` 对本批文件零诊断的要求（D 类 `CloseOwner` 按冻结差集规则归因，阶段 2 仍按 `REG-SUMMARY-FLAGS` 如实记录原始退出码与 `fullRegressionGreen`）。

### 2.6 真实包临时副本负例与日志重定向实证

1. **三个瘦身负例在真实包副本上的实际拒绝验证**（cwd `W/test-new`）：
   - 只读使用本地已裁剪包 `appRoot`（mac arm64 staging 包，编译器/PDF 规则与平台无关部分相同），对每次负例 `fs.cpSync` 到 `os.tmpdir()` realpath 下的独立临时副本，`verifyProjectResources` 只读运行（不启动 Electron、不修改原包），`finally` 删除副本与外层临时根。
   - 结果 JSON：`extra mysql compiler`、`delete kept compiler`、`extra build/pdf.mjs with mkdir` 三项全部 `rejectedByVerifyProjectResources: true`，`originalPdfjsUnchanged: true`，`tmpRoot removed: true`。
   - 这直接证明修复负例③后，拒绝发生在 `await assert.rejects` 内的 `verifyProjectResources`，而不是变异写文件自身 `ENOENT`。stderr 仅有 `MODULE_TYPELESS_PACKAGE_JSON` warning，不影响结果。
2. **`static-check.log` 修复后重定向模式验证**：
   - 在 `/tmp` 临时目录模拟外层 `> build-info/static-check.log 2>&1`、Node 内仅 `mkdirSync(buildInfo)` 并写 `result.json`：
   - 输出 `node rc=0; cat output: gate line 1; entries: result.json static-check.log` —— `static-check.log` 保留且内容完整，`cat` 成功。临时目录已删。

### 2.7 审计器 CLI、`mustHaveBaseline`、模块导出边界探针

在 `os.tmpdir()` 临时构造扁平合成证据 fixture（`ready.json`/`input.json` 放在 `evidenceDir` 之外以免污染清单，`finally` 删除整个临时根并确认 `tmp removed: true`）：

- `audit-guest.mjs` 命名空间导出精确为 `['auditGuestEvidence', 'combineTargetVerdict']`（2 个）；RGA 导出数为 `23`。
- `mustHaveBaseline` 跨目标负/正对照（均打印实际 `reasons` 区分原因）：
  - `mac-x64` 无基线：API 返回 `passed:false`，唯一原因是 `assert.ok(arrOk(m.baselineSamples))`；CLI 退出码 `1`。
  - `linux-x64` 无基线（默认 `requireBaseline:false`）：API 返回 `{"passed":true,"reasons":[]}`；CLI 退出码 `0`、`passed:true`。说明强制基线只影响 Mac（及显式要求时），未误伤托管 Win/Linux 无基线场景。
  - `win-x64` 无基线默认通过已由独立复跑的 `EXTRA-AUDIT-01` 覆盖。
- `runCli` 补充边界实测（每项均检查退出码、stdout 物理单行、`JSON.parse` 成功）：全部符合预期——
  - 合法 `--k v` 与合法 `--k=v` 混合（含 `--expected-ready-timeout-ms=90000`）：退出 `0`，单行 JSON `passed:true`。
  - 退出码均为 `2` 且单行 JSON `passed:false` 的用例：`--evidence=`、`--expected-ready-timeout-ms=`、重复 `--require-baseline`、重复布尔混写（`--require-baseline` + `--require-baseline=true`）、`--require-baseline true`（值变多余位置参数）、中间插位置参数、末尾裸 `--bogus`、超时 `0`、超时超安全整数（21 位数字）、超时小数 `90000.0`、`--ready` 文件不存在、`--ready` 内容为坏 JSON（另 `EXTRA-AUDIT-03` 覆盖了 `--bogus value`、重复 `--target`、非法 target、`abc`/` 90000 ` 超时、`--require-baseline=true`、`--ready` 末尾缺值、缺 `--input` 等，均退出 2）。

### 2.8 `isDirectRun` 与 Promise 迟到拒绝实证

在临时目录中对两个脚本各跑 5 种调用方式：

| 调用方式 | `release-guest-accept.mjs` | `verify-packaged-pdf-synthetic.mjs` | 判定 |
|---|---|---|---|
| `node -e` 导入，`process.argv[1]` 为 `file://...` URL（RGA-U19 形式） | 退出 `0`，stdout `IMPORT_OK`，stderr 空 | 同左 | 正确不触发 CLI |
| `node -e "await import('<URL>'); console.log('IMPORT_OK')"`（代码内字面 URL，无 `argv[1]`） | 退出 `0`，`IMPORT_OK` | 同左 | 正确不触发 CLI |
| 直接 `node <脚本>`，脚本路径带 `/tmp` 符号链接前缀（路径串与 realpath 不同已确认） | 无参退出 `2` | 无参退出 `2` | 正确触发 CLI |
| 直接 `node <自定义 symlink 文件路径>` | 无参退出 `2` | 无参退出 `2` | 正确触发 CLI |
| `node -e 'await import(process.argv[1])' <脚本普通绝对路径>`（把脚本路径本身放在 `argv[1]`） | 退出 `2`，同时打印了 `IMPORT_OK`（说明 `main` 被触发后因无参设 exitCode 2） | 同左 | 边缘调用歧义，记非阻断 `建议`（见 §5 #1） |

每次 import/无参测试后临时目录内除测试自己创建的两个 symlink 外无新增脚本产物。所有临时目录已清理。

Promise 拒绝实测：

- 按 RGA `ordExitPromise.then(onOkThrow, onErrThrow)` 派生 Promise 的结构做 `Promise.race([markerResolved, earlyExitOrError])`：让 race 先由 marker 侧解决，再在 10ms 后让 `base` 完成使派生分支迟到 reject；监听进程 `unhandledRejection` 80ms → 计数为 **0**。证明 `Promise.race` 在结算后仍保留对落选分支的内部 reject 处理钩子，不会触发未处理拒绝。

### 2.9 故障注入证据只读核对

- `fault-tests/evA/guest-accept.json`：`passed:false`、`step:'theme'`、`failure.message:'injected-theme-failure-for-cleanup-test'`、`theme:null`、`cleanupWarnings:[]`；此前 `ordinary` 真实运行成功（`exit:{code:0,signal:null}`、`forcedCleanup:false`、`markerBytes:115`）；`runA.exit` 内容为 `1`（shell 在子进程结束后才写入该文件，证明进程未挂起）。
- `fault-tests/evB2/guest-accept.json`：`passed:false`、`step:'ordinary'`、`failure.message:'ordinary launch early exit [7,null]'`、`cleanupWarnings:[]`；`startedAt` `...36.534Z` 与 `completedAt` `...36.707Z` 相差 **173ms**（远小于 1s）；其 stack 指向当前文件 `:928` 与 `:943`，与本轮读取的现行源码行号完全一致（证明该测试跑的就是最终行号版本）；`runB2.exit` 为 `1`。临时注入脚本已被主代理清理。

---

## 3. 第 1 轮 #1–#16 逐项结论

| 第 1 轮编号（原严重度） | 本轮结论 | 独立核对的依据 |
|---|---|---|
| **#1**（阻断）`pkgCheckJs` 删除正在写入的 `static-check.log` | **已验证修复** | `gen-workflows.mjs:339-340` 仅剩 `fs.mkdirSync(buildInfo, {recursive:true})`，`rmSync(buildInfo)` 在生成器中已无残留；外层重定向与 `cat`（`gen-workflows.mjs:577-580`）配合正常。生成 YAML 与生成器内存输出逐字节一致。`§2.6` 实证 `node rc=0`、`cat` 成功、`build-info` 同时含 `static-check.log` 与结果文件；Windows 侧也不再删除打开句柄所在目录。 |
| **#2**（阻断）负例③ `build/` 父目录不存在 | **已验证修复** | `gen-workflows.mjs:499-503` 在 `writeFileSync` 前新增 `fs.mkdirSync(path.dirname(p), {recursive: true})`（生成 YAML 已同步，字节一致）。在本地真实裁剪包 fresh 临时副本上实测 3 个负例全部被 `verifyProjectResources` reject（`§2.6`），原包 PDF 快照不变、临时副本清理干净。 |
| **#3**（阻断）测试文件 3 处 `TS2769` | **已验证修复** | `release-guest-accept.test.ts:408` 与 `packaged-pdf-synthetic.test.ts:163` 均用 `as unknown as NodeJS.ProcessEnv`，运行时 env 仍精确 3 键（`RGA-U19` 断言干净 cwd 为空也验证了未往 env 外写文件）。本轮内存全 Program 检查两个 tsconfig 本批 4 文件诊断均 `0`（`§2.5`），与 `tsc-*-final-s1.log` 一致。 |
| **#4**（严重）Windows `launchPath` 被宿主 POSIX `isAbsolute` 拒绝 | **已验证修复** | `audit-guest.mjs:5` 引入 `posix`/`win32`，`:109` 按 `target === 'win-x64' ? win32.isAbsolute : posix.isAbsolute` 判断并检查非空长度。`EXTRA-AUDIT-01`（独立复跑通过）验证合法 `C:\...` API/CLI 均通过、`C:foo` 盘符相对路径均拒绝。 |
| **#5**（严重）Mac 强制基线在默认审计与 CLI 可绕过 | **已验证修复** | `audit-guest.mjs:134-135` `mustHaveBaseline = requireBaseline || target === 'mac-arm64' || target === 'mac-x64'`，CLI 新增布尔 `--require-baseline` 并在 `:326` 传入。独立复跑 `EXTRA-AUDIT-02` 与本轮 `§2.7` 补测共同确认：Mac arm64/x64 无基线默认 API 拒绝、CLI 退出 1；带基线通过；`linux-x64`/`win-x64` 默认无基线仍正常通过；TCG `180000` + `--require-baseline` 组合正确且超时错配仍拒绝。 |
| **#6**（一般）gate 证据文件名/字段名不一致与 `completed_at` 漏检 | **已验证修复** | `gen-workflows.mjs:175` 按 `inputRel.split('/').at(-1)` 写 `verify-input.json`/`retry-input.json`；`:190` 断言 `completed_at` 非空、`Date.parse` 有限且 `<= Date.now()`；`:194` 写 `id: run.id`（`producer-gate.json` 字段集现为 `id, head_sha, status, conclusion, path, created_at, jobs, producersCompletedAtMax`，与 `02-plan.md:655` 一致）；`:222` 写 `{passed: true, ...macResults}`（顶层键 `passed`、`mac-arm64`、`mac-x64`）。Grep 核对内部无旧 `macs`/`input.json`/`producer-gate.producerRunId` 读者：`gate-final-check.mjs`（`gen-workflows.mjs:724-727`）只检查文件存在与 `mac-dmg-check.json.passed === true`，无错位（详见 §4）。 |
| **#7**（一般）RGA 失败遗留 Electron、`launchReady` 丢句柄、早退 Promise 未处理 | **已验证修复** | 所有 4 处 `once(child,'exit')`（`:794,925,956,985`）均立即挂 `.catch`（`§4` Grep 核对）。`closeAndReapHandle`（`:782-789`）与 `launchReady` `try/catch`（`:796-809`）、`theme`/`sharp`/`locale` `liveHandles` 在 `finally` 先清理句柄再 `cleanupTemp`（`:1095-1098,1168-1171,1191-1194`）均已落地。`ordinary` `stopMarkerPoll` 作用域正确（`let` 在 `:922` 块外层、`finally` `:953` 置 true），`Promise.race` 迟到拒绝实测 `unhandledRejection` 为 0（`§2.8`）。故障证据 `evA`（theme 失败清理、rc=1、无 `cleanupWarnings`）与 `evB2`（173ms 落盘早退、rc=1）只读核实为真。 |
| **#8**（一般）`guest-accept.json` 二次写 / 前置初始化在 `try` 外 | **已验证修复** | `report` 与 `spec` 在 `try` 前同步构造（`:820-830` 均为对 `parseArgs` 已校验值的纯同步操作，不会抛错），`await mkdir(evidence)` 已移入内部 `try`（`:839`）；参数合法后唯一写文件处在内部 `finally`（`:1208-1210`）。底部守卫 `isDirectRun`（`:1214-1222`）的 `main().catch` 只设 `process.exitCode` 不写文件。两个脚本 `isDirectRun` 在 URL import/字面 import、`/tmp` 符号链接路径直接执行、自定义 symlink 直接执行下行为均实测正确（`§2.8`）。 |
| **#9**（一般）审计器 CLI 解析不严、`sharpLazy` 漏检 | **已验证修复** | `runCli`（`audit-guest.mjs:256-334`）严格白名单、支持 `--k v` 与 `--k=v`、拒绝空 `=值`、重复/未知/位置参数、非法 target 与非 `/^\d+$/` 或超安全整数超时、ready/input 不可读或非法 JSON 均退出 2 输出单行 JSON。独立复跑 `EXTRA-AUDIT-03` 加本轮 `§2.7` 15 组边界用例全部符合预期。`sharpLazy`（`:215-222`）9 键 `Object.hasOwn`、`Array.isArray(s.after.sharpMatches)` 已加，`EXTRA-AUDIT-04` 5 种负例全部拒绝。 |
| **#10**（一般）4 处单测断言低于规格 | **已验证修复** | ① `package-slimming.test.ts:343` `makeMeta` 为 `{name: pkgPath, ...entry, optional: true, ...extra}` 且保留 `'libc' in meta === false` 断言；`:353-357` 3 个 glibc 包在全部 5 个 ctx 下断言 `true`（musl 包矩阵 `:348-352` 完整）。② `RGA-U14`（`release-guest-accept.test.ts:288-290`）改为 `slice(0,19).concat([libc])` 恰 20 个含 libc 并断言 `false`。③ `PDFS-U03`（`packaged-pdf-synthetic.test.ts:98-114`）补齐 `platform/arch/checkedResourceHashes/pageCount/renderedPages/inkByPage/pdfjsUnexpectedFiles` 非类型/非有限/长度不符值及 4 个布尔键各 4 种非布尔值的 `assert.throws`。④ `RGA-U19`（`release-guest-accept.test.ts:416,422`）在每次 import 与无参运行后均断言 `readdirSync(cleanTmp)` `deepEqual []`。全部含在本轮复跑的 64/64 GREEN 中。 |
| **#11**（一般）`PDFS-U05` 临时目录泄漏 | **已验证修复** | `packaged-pdf-synthetic.test.ts:149-172` 只建一个外层 `root`，`tmpHome`/`wrongPath`/`input`/`out` 全部置于其下，内层 `rm(tmpHome)` 已删，统一由外层 `finally` `rm(root)` 清理。`wrongPath` 路径为 `.../pdf-guard-XXXX/not-token-dir`，不含 token 子串，守卫测试语义不变。本轮跑完 7 文件测试后 `os.tmpdir()` 无任何 `pdf-guard-*`/`not-token-dir-*` 残留（与第 1 轮实测 10 个残留形成对照）。 |
| **#12**（一般）`check-workflows.mjs` 3 处静态盲区 | **已验证修复** | `check-workflows.mjs:82-85` `needs.` 扫描已移出 `runs-on` 类型判断并分别判字符串；`:219-226,242-243` 每行 `markerReGlobal` 计数，起始行断言恰 1 个标记、body 禁嵌套标记、标记总数等于块数；`:135` 硬断言 `retry-select` 含 `$GITHUB_OUTPUT` 行数为 8。在当前 YAML 上独立重跑 `check-workflows.mjs` 退出码 0。 |
| **#13**（建议，已采纳）审计器多导出与防御断言 | **已验证修复（采纳项已落实）** | `verifyFlatManifestDirectory`（`audit-guest.mjs:57`）已去 `export`，模块命名空间实测精确 2 个导出；`installerSha256` 64hex 正则（`:106`）与 `g.thresholds` 深等 `{maxMedianKiB:983040,maxSingleKiB:1146880}`（`:149`）均已加入。 |
| **#14**（建议，已采纳）自测逐用例清理与注释位置 | **已验证修复（采纳项已落实）** | `run-audit-selftest.mjs` 已无顶层 `selftestRoot`/`process.on('exit')`；`makeFixture` 每次独立 `mkdtempSync`（`:45-48`）并记录到当前测试 `dirs`，各 test 的 `finally` 置空 `activeFixtureDirs` 后逐个 `rmSync`（保持 7 个 test ID 不变，独立复跑 7/7 过、零残留）。`packaging-slimming.mjs` 注释已分开：`muslPackageName` 前仅 JSDoc（`:57`），说明 `libc` 或 musl 包名的注释移到 `keepsOptionalPackage` 上方（`:64-65`），文字准确。 |
| **#15**（建议）Windows PDF 极简 env 未实测 | **合理维持** | `verify-packaged-pdf-synthetic.mjs:155,316` 维持冻结 env 未改；处置表说明保持冻结文本、Phase A `PDF-SYNTH-WIN` 首跑重点观察，若出现系统 env 缺失异常再按规则同步修订计划用新批次处理。这与第 1 轮审核建议一致（该写法与官方 probe/测试及计划 `:301,307` 明文一致，Worker 侧有官方模板依据），不构成阻断。 |
| **#16**（建议）PDF 前置 `realpath` 与 `cleanupWarning` 键口径 | **合理维持** | `:253-256` 前置 `realpath` 按 `02-plan.md:292` 冻结绑定保留；CI 路径在 `pkgCheckJs:365` 已先断言 `appRoot/package.json` 存在且 workflow 先定位唯一 staging，正常流程不会触发 try 前 ENOENT。成功且无清理警告时由 `assemblePdfResult` 产出精确 14 键（单测 `PDFS-U03` 验证）；极端清理失败多 `cleanupWarning` 键是 `02-plan.md:314` 明文允许的口径，处置表已向本地复核说明。底部守卫改为 `isDirectRun` 后未引入行为回退（`RGA-U19`/`PDFS-U04/U05` 及本轮实跑通过）。 |

---

## 4. 对第 2 轮重点核查项的专项确认

### 4.1 `stopMarkerPoll` 与 `earlyExitOrError` Promise 安全性

- **作用域**：`let stopMarkerPoll = false` 在 `:922` 声明于 `ordinary` 块级作用域、`try` 之外，因此 `try` 内的 `waitMarker` 闭包、`catch` 后的 `finally`（`:953`）都能访问，无 TDZ/未定义引用。
- **循环终止**：
  - marker 找到分支：`waitMarker` 命中后立即 `return`，循环本身已退出，不存在残留轮询；`stopMarkerPoll` 在后续正常退出后由 `finally` 置 true 无副作用。
  - 早退/超时分支：`Promise.race` 在 `earlyExitOrError`（或 marker 超时 rejection）结算后立即进入 `catch`/`finally`，`stopMarkerPoll = true` 立即置位；落败 `waitMarker` 最多在剩余的 `sleep(500)` 到点后被唤醒，回到 `while (!stopMarkerPoll)` 条件即退出，不再 lstat 已删除目录、不抛新错误。
- **Promise 拒绝处理**：
  - `ordExitPromise` 自身在 `:926` 立即 `ordExitPromise.catch(() => {})` 标记 handled，同时保留原 Promise 供 `:945` `await bounded(ordExitPromise, ...)` 消费原结果。
  - `earlyExitOrError`（`:927-930`）对 fulfill 和 reject 都映射为抛 `Error`；`Promise.race([waitMarker(), earlyExitOrError])` 在创建时即对两个分支挂上内部 then 处理函数，race 结算后这些处理函数不会摘除。本轮按完全相同结构做迟到 80ms 拒绝实测，`unhandledRejection` 事件计数为 **0**。
  - 因此普通关窗成功后 `ordExitPromise` 完成导致派生的 `earlyExitOrError` 迟到抛错，只会进入已结算 race 的 no-op reject 钩子，不会导致进程崩溃或改变已写报告。

### 4.2 `closeAndReapHandle` 在正常成功路径不会误杀、不会把二次 `close` 异常带进报告

- 杀进程条件是 `child && child.exitCode === null && child.signalCode === null`（`scripts/release-guest-accept.mjs:785`）。Playwright 的 `'exit'` 事件触发前 Node 已给 `child.exitCode` 赋值（`0`），而各正常退出路径都在 `await` 取得 `exit` 之后才写报告、进入 `finally`，所以正常结束句柄**不会进入 `kill`**。
- `app.close()` 重复调用安全性：本地 `playwright-core/lib/coreBundle.js:63528-63536` 显示 `ElectronApplication.close` 是 **`async close()`**，内部 `await this._context.close()` 并对 `TargetClosedError` 直接 `return`；`async` 函数同步错误也只会转为 rejected Promise。`closeAndReapHandle:788` 写成 `bounded(app.close().catch(() => {}), timeoutMs, 'stage cleanup').catch(() => {})`，且 `bounded`（`:484-493`）自带 `timer.unref()` 与 `finally clearTimeout`，因此不会因二次调用同步抛错、不会卡死、不会残留计时器。
- `closeAndReapHandle` 内部所有可失败操作均已捕获，不会 reject 到外层 `finally` 从而覆盖成功报告；函数体也不读写任何 `report` 字段。
- `theme` 的 `liveHandles` 虽未在正常退出后移除句柄，但正由上两条保证对已退出句柄只做无副作用的空操作；`sharp`/`locale` 同理；`measureRun` 仅在 `!exited && app` 时调用（`:1022-1024`）。正常成功路径的 `exit`、`forcedCleanup` 均保持原计算结果。

### 4.3 `audit-guest.mjs` CLI 与 `mustHaveBaseline` 汇总确认

- `runCli` 对提示列举的边界全部实测覆盖且正确：`--k=v` 空值（退出 2）、重复布尔 flag（含混写 `--k`/`--k=true`，退出 2）、缺任一必填 flag（退出 2，`EXTRA-AUDIT-03` 测缺 `--input`，代码 `:285` 同时检查 `opts.evidence/target/ready/input` 四个非空，逻辑对称）、混合 `--k=v` 与 `--k v`（合法组合退出 0；同一 flag 混写两次被 `seen` 拦截退出 2）、多余位置参数（中间/末尾均退出 2）、值 flag 空格形式下一 token 以 `--` 开头（`:281` 判缺值退出 2）。`=` 分支保留后续 `=` 字符（`indexOf('=')` + `slice(eq+1)`），带 `=` 的合法路径值不会被截断。
- `mustHaveBaseline` 与 `AUDIT-SELF-00` 口径一致：`AUDIT-SELF-00` 按 `03-tests.md:287` fixture 本就带 5 个 `baselineSamples` 和默认 `evaluateMemoryGate`（默认 `thresholds` 恰为 983040/1146880），本轮独立复跑 `AUDIT-SELF-00` 通过，说明新增的 `mustHaveBaseline`、`g.thresholds` 断言与冻结 fixture 完全兼容。Mac x64 也自动强制基线，Win/Linux 默认无基线不被误伤；本地 TCG Linux 只需宿主审计时显式传 `requireBaseline: true` 或 CLI `--require-baseline`（已有实测覆盖）。

### 4.4 三份最新 YAML 与 gate 内部引用一致性

- 三份 YAML 与当前 `gen-workflows.mjs` 内存输出逐字节一致（非手改残留），独立运行 `check-workflows.mjs` 全部 `REL-YML-01..07` 通过。
- `REL-YML` 依赖的关键结构本轮从解析后的 YAML 与生成器源码复核未回退：job 集合、`if`/`needs`/`runs-on`/`timeout-minutes`/`permissions`、钉死 SHA、Windows autocrlf 在 checkout 前、`setup-node` 在一切 node/npm 之前、sparse 精确项、`shell: bash` 与 heredoc 语法检查、retry 8 行 `$GITHUB_OUTPUT` 格式均满足。
- `gate`/`retry-gate` 修改后的字段/文件名内部引用一致：
  - 写文件：`verify-input.json` 或 `retry-input.json`（`:175`）、`producer-gate.json`（含 `id`）、`mac-dmg-check.json`（`{passed:true, 'mac-arm64':..., 'mac-x64':...}`）、`gate-result.json`、`gate-check.log`、`gate-check.exit`（失败时另有 `gate-failure.json`）。
  - `gate-final-check.mjs`（`gen-workflows.mjs:716-731`）检查 `PUSHEV_OUTCOME === 'success'`、`gate-check.exit === '0'`、`producer-gate.json`/`mac-dmg-check.json`/`gate-result.json` 存在及 `mac-dmg-check.json.passed === true` —— 全部与实际写出路径/键名匹配。
  - `MANIFEST_JS` 对目录内全部普通文件自排除生成清单，文件名变化不影响清单规则；gate 证据目录仍全为扁平顶层文件（DMG 拼接目录在 `$RUNNER_TEMP/dmg-stage` 不在 `gate-evidence`）。
  - Grep 确认生成器中不存在读取旧 `macs` 键、旧 `input.json` 文件或 `producer-gate.producerRunId` 字段的代码；剩余的 `input.producerRunId` 都是读取输入 JSON 自身规定的 `producerRunId` 字段（输入 JSON 该字段未改名，正确）。

---

## 5. 非阻断新发现（仅 `建议`，不影响通过结论）

以下 3 项均为极小概率边缘一致性或极短延迟优化，经核实**不触及任何现有调用链、不导致假通过/假失败、不影响任何阶段门禁**，因此无需为它们阻塞本轮通过；主代理可在冻结 `S` 前自行决定是否顺手采纳（若改主仓脚本需同步 `W/test-new` 并重跑相关单测）。

1. **`[建议]` `isDirectRun` 可额外排除 `node -e`/`-p` eval 模式，消除 `argv[1]` 恰好等于脚本路径时的歧义**
   - 位置：`scripts/release-guest-accept.mjs:1214-1217`、`scripts/verify-packaged-pdf-synthetic.mjs:359-362`。
   - 实测现象：所有规定的导入与直接运行方式均正确（`§2.8` 前 4 行全对）；只有当调用者显式执行 `node -e 'await import(process.argv[1])' /abs/path/script.mjs`（把被 import 脚本自身路径放在 `process.argv[1]`）时，单靠 realpath 相等无法区分“以该文件为入口执行”与“在 `-e` 里把该文件路径当参数传入”，会触发 `main()` 使进程以退出码 2 结束（同时 import 本身已执行并打印 `IMPORT_OK`）。当前工作流与宿主驱动都是在 `.mjs` 文件内 import（其 `argv[1]` 为外层脚本路径），或按 RGA-U19 传 URL 参数，均不会遇到此情况；旧 `pathToFileURL(resolve(argv[1]))` 守卫对纯路径 `argv[1]` 也有同样性质。
   - 可选精确修复（利用 eval 模式必在 `process.execArgv` 带 `-e`/`--eval`/`-p`/`--print` 的事实，而直接运行脚本不会带这些项）：
     ```js
     const isDirectRun = (() => {
       try {
         if (!process.argv[1] || process.execArgv.some(a =>
           a === '-e' || a === '--eval' || a.startsWith('--eval=') ||
           a === '-p' || a === '--print' || a.startsWith('--print='))) return false
         return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
       } catch { return false }
     })()
     ```
2. **`[建议]` `runCli` 的 `--k=v` 分支可同步拒绝以 `--` 开头的值，与空格分支保持一致**
   - 位置：`docs/evidence/release-slim-20261225/drivers/audit-guest.mjs:278`（`if (!val)`）对照 `:281`（`!val || val.startsWith('--')`）。
   - 实测现象：`--evidence=--weird`（不与其它 `--evidence` 重复）会把 `--weird` 当作路径接受，随后因目录不存在走审计失败退出码 `1`（fail-closed，`passed:false`，绝不会误通过），而空格形式 `--evidence --weird` 走参数错误退出码 `2`。`--target=--foo`、`--ready=--foo` 因后续白名单/读文件失败实际也都退出 `2`。
   - 可选修复：将 `:278` 改为 `if (!val || val.startsWith('--')) { bad = true; break }`。正常不含 `--` 前缀的绝对/相对路径不受影响。
3. **`[建议]` `ordinary` 强杀清理处 `sleep(3000)` 落选定时器可改用已有 `bounded` 清除**
   - 位置：`scripts/release-guest-accept.mjs:956`：
     `await Promise.race([once(child, 'exit').catch(() => {}), sleep(3000)]).catch(() => {})`。
   - 影响说明：只在普通启动失败且走到 `SIGKILL` 清理的路径触发（子进程提前退出路径 `child.exitCode` 已非 null，不进入该分支，所以 `evB2` 173ms 即退出）。若 SIGKILL 后子进程很快退出，`Promise.race` 虽立即完成，但落败的裸 `sleep(3000)` 未 `unref`/未清除，最多让 Node 进程多存活约 3 秒。远小于 workflow wrapper 的 25 分钟超时，不影响任何门禁结论。
   - 可选修复（复用已有 `bounded`，其定时器 `unref` 且在完成时 `clearTimeout`）：
     ```js
     await bounded(once(child, 'exit'), 3000, 'kill exit timeout').catch(() => {})
     ```

---

## 6. 后续阶段执行提醒（非代码缺陷）

1. **本地 TCG Linux 审计调用参数**：宿主离线审计本地 Linux VM 时，除 `--expected-ready-timeout-ms 180000` 外，显式传 `requireBaseline: true` 或 CLI `--require-baseline`（当前实现已对 Mac 自动强制，对 Linux 依赖显式开启；`EXTRA-AUDIT-02` 已验证该组合）。
2. **外层证据聚合脚本仍需按第 1 轮 §6.2 清单落实**：`audit-guest.mjs` 按冻结规格只覆盖 §7.4 清单与 §7.2 第 1–6 条离线 JSON 检查（加已核对的 `combineTargetVerdict`）。正式记目标通过前，外层聚合必须真实调用 `combineTargetVerdict`，并核对 jobs API 时间顺序（producer completed ≤ gate started ≤ verify started、`run.created_at`/`gate.started_at` 与 `readyAt`、retry 单调性）、`runner_id` 与 `runner.labels`、非目标 retry job `skipped`、证据 `input` 与外部 `ready`/`verify-input`/`retry-input` 一致性、`E/raw-branches/<branch>` realpath 归属与提交 bot 身份，以及 gate 分支的 `producer-gate.json`/`mac-dmg-check.json` 交叉核对。
3. **第 7 条人工视觉与冻结后纪律**：托管目标记为 `packageAcceptancePassed` 的一部分前，必须按规格用 `ReadMediaFile` 逐张查看对应轮次 `vm-first.png`/`vm-reopen.png` 原图并记录 SHA 前 12 位与观察结论到 `05-verification.md`；随后按计划构造 `S`、跑 `REL-YML`/`PUSH-SELF` 预推与阶段 2 `REG-*`（全量回归期间不并发 QEMU/构建），如实按 `REG-SUMMARY-FLAGS` 区分 `packageAcceptancePassed` 与 `fullRegressionGreen`（当前 D 类 `CloseOwner` 使原始 `tsc` 退出码非零，按冻结规则后者应如实记 `false` 而非手工写 `true`）。


---

## 复审后补充处置（主代理）

第 2 轮复审结论为 **`通过`**，无 `阻断`/`严重`/影响门禁的 `一般` 问题。主代理在冻结 `S` 前顺手采纳了 §5 的 3 条非阻断 `[建议]` 精确小改进：
1. 两个脚本的 `isDirectRun` 增加 `process.execArgv` 的 `-e`/`--eval`/`-p`/`--print` 排除（消除 eval 导入时 `argv[1]` 恰等于脚本路径的歧义）；
2. `audit-guest.mjs` `runCli` 的 `--k=v` 分支同步拒绝空值或以 `--` 开头的值；
3. `ordinary` 强杀等待改用 `bounded(once(child, 'exit'), 3000, 'kill exit timeout').catch(() => {})`（`unref` 且完成清除计时器，消除最多 3s 落选定时器驻留）。

采纳后已在 `W/test-new` 重跑 7 个定向测试文件（`E/tdd/green-final-stage1.tap`：`tests 64, pass 64, fail 0, cancelled 0, skipped 0`）与两组审计自测（`E/tdd/audit-selftests-final.log`：`tests 11, pass 11`），并实测 `node -e` 带 `argv[1]` 导入退出码 0 不触发 `main`、直接 `node <脚本>` 无参退出码 2。本轮未改动任何 `.ts` 文件，此前 `tsc-foundation-final-s1.log` / `tsc-main-final-s1.log`（本批 4 个测试文件 0 诊断）继续有效。

**代码审核链至此闭合（第 1 轮不通过 → 修复与处置 → 第 2 轮独立复审通过）。**

---

## 附录：`push_orphan_dir` 真实 GitHub HTTPS 认证勘误（探针实证）

- Phase A 首次推送 `Cb1 = a273057bf3ea87cef1dc7424d0476758e34bb88f` 后，`preflight` 在 3 秒内失败、`package-*` 正确 `skipped`（run `51713554452`），远端未产生任何 `release-020-*` 分支。
- 在独立临时分支 `probe/020-push` 执行权限探针（run `51714038310`，探针分支已删除，证据 JSON 存 `E/probe-push-annotations.json`），通过公开 `check-run` `::notice::` annotations 取得真实结果：
  - `GITHUB_TOKEN` **具有 `contents: write` 写权限**（REST 建 blob `rc=0`；Basic `git push --dry-run` `rc=0`；URL credential `rc=0`；`NOSYSTEM` 不影响 Basic）。
  - 原 `PUSH_FN` 使用的 `Authorization: Bearer $GH_TOKEN` 被 Git smart HTTP 端点拒绝：`rc=128 detail=fatal: could not read Username for 'https://github.com': No such device or address`（Git 凭据提示在非交互环境失败），`git push` 因此 `|| exit 1` 失败。
- 修复：`PUSH_FN` 在 push 前计算 `b64="$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')" || exit 1`，push 行 `GIT_CONFIG_VALUE_0` 改为 `"Authorization: basic $b64"`（与 `actions/checkout` 同一 Basic 机制；`GIT_CONFIG_VALUE_0` 全文仍恰 1 处、仍走 env `GIT_CONFIG_VALUE_0` 不进 argv、不写 `.git/config`）。`gate` 脚本内对 `api.github.com` REST `fetch` 使用 Bearer 符合 GitHub REST 规范，不改。
- 同步更新：`test-push-helper.mjs` 的 `PUSH-SELF-05` 静态期望由旧散文的 `"Authorization: Bearer $GH_TOKEN"` 改为 `"Authorization: basic $b64"` 并断言 `x-access-token` 编码行存在（保留 `03-tests.md` 冻结原文不改，在此披露冲突与实测依据）；本地 `PUSH-SELF-01`–`05` 与 `REL-YML` 在最新 YAML 上全部重跑通过（`E/tdd/rel-yml-check.log`、`E/tdd/push-helper-selftest.log`）。
- 工作流提交链在 `build/0.2.0-vm` 上保持线性非 force：`R0 (f56231ee…) → Cb1 (a273057b…，preflight 失败未出包) → Cb2 (` + Cb2 + `，Basic 修复)`。`S`（`af781a40…`）未变，产品代码与测试零改动；`git diff --name-only S Cb2` 仍精确为 4 个 `WORKFLOW_DIFF_PATHS`。正式 Phase A producer run 只认 `head_sha === Cb2` 的 `release-020.yml` run，旧失败 run 不计入验收。
- `B_GIT` bare 仓库 `update-index --force-remove` 在纯 bare 默认环境报 `must be run in a work tree`（预置 smoke test 即发现），统一为索引命令附加 `GIT_WORK_TREE=/tmp` 环境变量后通过 smoke test；`read-tree`/`--add --cacheinfo`/`write-tree` 均继续使用临时 `GIT_INDEX_FILE` 操作，未执行任何 worktree `git add`/`git rm`。


---

## 第 3 轮补充审核（S1→S2 Windows PDF 热修复，冻结后增量独立子代理只读审核）

- 审核对象：`S1`（`af781a4079e5e7c15a2a479f0ee8d71852b8f47b`）→ `S2`（`641362301a1cbab8516f372f1c3436b17f45e95c`），变更路径严格 3 个：`desktop/main/novel-import-pdf-resources.ts`、`scripts/verify-packaged-pdf-synthetic.mjs`、`tests/unit/packaged-pdf-synthetic.test.ts`。
- 独立审核子代理类型：`explore`（全程只读，明确禁止其修改文件、跑测试/构建/tsc/QEMU；主代理核验其报告中的 git 与 TAP 数字）。
- 审核结论：**通过**（0 阻断、0 严重，3 条非阻断建议/操作前提提醒）。

### 第 3 轮审核报告原文

## 审核结论：通过

放行 `S2`（`641362301a1cbab8516f372f1c3436b17f45e95c`）进入构建验证。未发现阻断或严重问题；三处改动精准对应已被云端探针实证的 Layer 1 / Layer 2 根因，影响面收敛，无调试残留或无关改动。下列一般/建议项均不阻断放行。

本次审核全程只读，仅使用 `Read` / `Grep` / `Glob` 与只读 git 命令（`rev-parse`、`diff`、`show`、`cat-file`）及证据文件查看命令，未修改/创建/删除任何文件，未运行测试、`node`、构建、`tsc` 或 QEMU。

---

### 1. 范围、纪律与快照一致性（已独立用 git 复核）

- `git rev-parse HEAD` = `9a3ffe05c915190204f893b2a4a7206a97df4eac`；`git cat-file -p 6413623...` 显示 `parent` 为 `HEAD`、`tree` 为 `541382ded87dba4552056921b04e6123ac49271e`，与 `docs/evidence/release-slim-20261225/s2-hotfix/freeze-verification.json` 的 `s2Tree` 一致。
- `git diff --raw af781a4... 6413623...`：仅 3 个 `:100644 100644 ... M` 条目（`desktop/main/novel-import-pdf-resources.ts`、`scripts/verify-packaged-pdf-synthetic.mjs`、`tests/unit/packaged-pdf-synthetic.test.ts`），无文件模式/软链接/新增删除变更，合计 `22 insertions(+), 3 deletions(-)`，与声明完全一致。
- `S2` 相对 `HEAD` 共 46 个变更路径；`package.json`、`package-lock.json`、`prisma`、`docs`、`categories.D` 相对 `HEAD` 的 diff 行数为 0。
- 已逐行通读 `S2` 的 3 个文件全文：
  - 无密钥/凭据（`0123456789abcdef` 仅为 `PDFS-U04`/`PDFS-U05` 的 `token` 格式参数测试常量；`randomBytes(8)` 是临时目录名随机后缀）。
  - 无云端临时诊断残留：`S2` 的脚本中没有 `DIAG_ERR_FILE`、`DIAG_WORKER_ERR_FILE`、`appendFileSync` 或 worker `error.stack` 写盘 hook（Grep 仅命中 `:143-144` 正常的 `cleanedP` 两行）；`childEnv` 保持干净，child 失败处理保持 `catch { process.exitCode = 1 }` 静默退出，`runWorker` 的 `env` 与 bootstrap 禁网逻辑未动。
  - `freeze-verification.json` 亦记录 `secretScanHits: 0`、`greenTestedByteIdentityVerified: true`、`categoryDUnchanged: true`。

### 2. 正确性：URL 以 `'/'` 结尾后的 pdfjs 加载链路

核查 `node_modules/pdfjs-dist/legacy/build/pdf.mjs` 与 `pdf.worker.mjs` 源码后确认：

- **根因与校验点**：`getFactoryUrlProp`（`pdf.mjs:15097-15105`）只要求字符串 `val.endsWith("/")`。`getDocument` 在 `pdf.mjs:21977`（`cMapUrl`）、`:21980`（`standardFontDataUrl`）、`:21981`（`wasmUrl`）同步调用它，位于 `novel-import-pdf-engine.ts:29` 的 `pdfjs.getDocument(...)` 调用处、其 `try{`（`:31`）之前。这与 r6 捕获的栈完全一致，也解释了异常为何落到 `novel-import-pdf-worker.ts` 外层 catch 被映射为 `render-failed`。
- **走 `NodeBinaryDataFactory` 而非 `fetch` / `URL`**：
  - `pdf.mjs:21997`：`src.BinaryDataFactory || (isNodeJS ? NodeBinaryDataFactory : DOMBinaryDataFactory)`。`engine.ts:29` 传了 `CanvasFactory` 但未传 `BinaryDataFactory`；`isNodeJS`（`pdf.mjs:6277`）在普通 Node worker 以及 Electron 主进程派生的 `worker_threads`（`process.type` 为 `'browser'` 或 `undefined`）中均为 `true`。
  - `engine.ts:29` 显式传 `useWorkerFetch: false`，因此既不走 `pdf.mjs:22004` 默认分支里的 `isValidFetchUrl(..., document.baseURI)`（不会触碰 Node 下不存在的 `document`），也使 `pdf.mjs:22016-22020` 直接 `new BinaryDataFactory({cMapUrl, standardFontDataUrl, wasmUrl})`。
  - Node 下 `PDFWorker.#isWorkerDisabled = true`（`pdf.mjs:22774-22775`），走同线程 fake worker（`:22900-22916` 的 `LoopbackPort` + `import(this.workerSrc)`），且因 `:22901` 的前置判断为 false 而跳过 `"Setting up fake worker."` 警告。`engine.ts:28` 已把 `workerSrc` 设为 `pathToFileURL(...).href`（规范 `file://` URL）。
  - `useWorkerFetch:false` 时主侧 `WorkerTransport` 通过 `"FetchBinaryData"` 消息（`pdf.mjs:23318-23326`）调 `this.binaryDataFactory.fetch(data)` → `BaseBinaryDataFactory.fetch`（`:15582-15601`）`const url = \`${baseUrl}${filename}\`` → `NodeBinaryDataFactory._fetch`（`:16146-16150`）→ `node_utils_fetchData`（`:16133-16137`）→ `process.getBuiltinModule("fs/promises").readFile(url)`（字符串路径）。
- **三个 URL 的拼接均安全**：
  - `cMapUrl`：`pdf.worker.mjs:40408-40412`（`fetchBuiltInCMap` 非 `useWorkerFetch` 分支）发送 `{kind:"cMapUrl", filename: \`${name}.bcmap\`}`。
  - `standardFontDataUrl`：`pdf.worker.mjs:40433-40437` 发送 `{kind:"standardFontDataUrl", filename}`（`filename` 如 `LiberationSans-Regular.ttf`、`Foxit*.pfb`）。补充：在 `useSystemFonts:true`（engine 的设置）且非 Symbol/ZapfDingbats 时，`pdf.worker.mjs:40424-40426` 提前 `return null`，本就不读 standard font 文件。
  - `wasmUrl`：`pdf.worker.mjs:15564-15567`（`WasmImage`）发送 `{kind:"wasmUrl", filename}`；且 `QCMS.setOptions` 在 `!useWorkerFetch` 时直接关闭 wasm ICC（`pdf.worker.mjs:8519-8521`）。
  - 三者统一走 `pdf.mjs:15598` 的 `${baseUrl}${filename}` 字符串拼接。`join(base,'cmaps') + '/'` 与文件名之间恰好一个分隔符，不会破坏任何文件名拼接。
- **Windows 混合分隔符合法性**：`cMapUrl` 在 Windows 为 `C:\...\pdfjs-dist\cmaps/`，是盘符开头的普通路径而非 `\\?\` verbatim 路径（`base` 来自 `require.resolve`，r6 错误消息已实证其为 `C:\Users\...` 无前缀形式）。libuv/Win32 对非 `\\?\` 路径会将 `/` 规范化为 `\` 后调 Win32 API，因此 `fs.readFile('C:\\...\\cmaps/GBK-EUC-H.bcmap')` 完全合法可用。
- **`regular()` 不二次处理 `cMapUrl`**：`novel-import-pdf-resources.ts:10` 的 `regular`（含 `realpath(path)!==resolve(path)` 检查）仅被 `:17` `regular(join(base,path),...)` 及 canvas/字体/LICENSE 调用；`cMapUrl`/`standardFontDataUrl`/`wasmUrl` 在 `:26` 原样 `return`，不经 `regular`、`realpath` 或 `resolve`。
- **影响面**：全仓 Grep 确认这三个 URL 字段的唯一消费方是 `desktop/main/novel-import-pdf-engine.ts:29`。该修复同时修正了 Windows 生产环境的 PDF 导入/预览（`novel-import-pdf-client.ts:83,93` 以 `node:worker_threads` 运行同一打包 `novel-import-pdf-worker.cjs`）。

### 3. Layer 1（`cleanedP` + `realpathSync.native`）与 `appCopy` 归属断言

- 代码位于 `scripts/verify-packaged-pdf-synthetic.mjs:142-146`：
  - `file:` 前缀经 `fileURLToPath` 转为平台路径；非 `file:` 走 `resolve(p)`（Windows 的 `path.win32.resolve` 将 `\\?\C:\...` 识别为盘符绝对根路径并保留 verbatim 形式；POSIX 下对绝对路径幂等）。随后 `realpathSync.native` 直接走 libuv `uv_fs_realpath`，绕开 JS 版 `realpathSync` 在 `\\?\` 路径上的 `lstat` `EISDIR` 缺陷。
- **`rp` 与 `appCopy` 前缀一致性有 Windows 实测证据，不会误判也不会误放行**：
  - 担心点在于 `appCopy` 用非 native `realpath`（`:124`）而 `rp` 用 `realpathSync.native`，两者在 Windows 的前缀形式是否不同。实测证据直接否定了这一风险：
    - `docs/evidence/release-slim-20261225/win-pdf-probe-compact-r4.json` 及 `win-pdf-probe-r4/pdf-diag-out/summary.json` 的 `stepsLog`（Windows runner，Node `24.18.0`）：输入 `in` 与 `cleaned` 均为 `\\?\C:\Users\...\skia.win32-x64-msvc.node`，而 `rp` 实测输出为 **`C:\Users\runneradmin\...\app\node_modules\...`**（libuv `uv_fs_realpath` 返回了去掉 `\\?\` 的盘符路径），`appCopy=C:\Users\...\app`，`match=true`。
    - `drivers/run-probe-win-pdf-r5.mjs:42` 的 `loopNew` 与 `S2` 的新循环 4 行**逐字符相同**；r6 证据（`win-pdf-probe-compact-r6.json`、`win-pdf-probe-r6/pdf-diag-out/summary.json`）表明 `pureLayer1Fix` 和 `layer1PlusWorkerErrCapture` 两个变体均用这段循环在 Windows 上通过了 Layer 1，失败点推进到了 worker 内 `inspect`（Layer 2 的 `Invalid factory url ... cmaps\`）。即 `S2` 的 Layer 1 代码已在 Windows 云端实证通过。
  - 安全性：`rp.startsWith(appCopy + sep)` 末尾带 `sep`，不会把 `.../app-evil/...` 等同前缀兄弟目录误放进来；两侧都经过 `realpath` 解软链接，指向 `appCopy` 外的 `.node` 软链接会解析到外部真实路径而被拒绝。child 内还有 `:127` 的 `assert.equal(appCopy, options.appCopy)` 与父进程 `realCopy = await realpath(appCopy)`、token 目录名检查（`:66, :268`）形成闭环。
  - POSIX（macOS/Linux）：`p` 为普通绝对路径，`resolve(p)` 规范化后经 `realpathSync.native` 得到 canonical 路径，与 `await realpath()` 得到的 `appCopy` 形式一致，`appCopy + '/'` 前缀检查正确。

### 4. 后续探针步骤在 Windows 上的风险评估（通读脚本与 engine/worker/diagnostics 后）

**结论：未发现明显逻辑、路径、文件锁或编码阻断障碍。**

- **r6 已在 Windows 实证通过的前置链路**：child 在受限 `childEnv`（仅 `PATH/HOME/TMPDIR/DISABLE_SYSTEM_FONTS_LOAD/NODE_ENV`）下正常启动并加载 `appCopy` 的 `@napi-rs/canvas`；Layer 1 通过；`runWorker` 创建带禁网 bootstrap 与受限 `env`（仅 `HOME/TMPDIR/DISABLE_SYSTEM_FONTS_LOAD`）的 worker 正常。worker 内 `loadPdfResources(appRoot)`（全部 201 个 `manifest.files` 的 `realpath`/`lstat`/sha256、字体 gzip/hash、LICENSE hash）**全部通过**，`GlobalFonts.register` 通过，`import('pdfjs-dist/...')` 通过，`preparePdfSourceText` 通过——因为 r6 异常发生在 `engine.ts:29` 的 `getDocument` 内，而上述全部位于 `:24-28` 之前。且失败的 `inspect` worker 是被 `runWorker` 正常 resolve 的（未抛 `PDF_PROBE_WORKER_FAILURE`），证明其退出码为 0、`worker.stdout/stderr` 无输出、`diagnosticSeal` 为 0。
- **`getDocument` 之后的路径与网络禁网兼容**：fake worker 用 `import('file:///...')` 加载 `pdf.worker.mjs`，资源读取走 `fs/promises.readFile`，均不经过 `http`/`net`/`fetch`，不会被 bootstrap 禁网拦截。
- **POSIX 对照证据充分（S1/S2 在 POSIX 上 PDF 行为逐字节一致）**：POSIX 下 `sep === '/'`，因此 `S1` 的 `join(base,'...')+sep` 与 `S2` 的 `join(base,'...')+'/'` 在 Linux/macOS 产生完全相同的字符串。相同合成 Helvetica 两页 PDF 探针已有通过证据：
  - `E/build-info/linux-x64/pdf-evidence/pdf-synthetic-result.json`：linux x64 `passed: true`、`checkedResourceHashes: 201`、`pageCount: 2`、`inkByPage: [2926, 2934]`（远超 `>1000` 阈值）、`negativeMissingRejected`/`negativeCorruptRejected`/`restoredRenderPassed` 全 `true`、`pdfjsUnexpectedFiles: []`。
  - `E/tdd/local-pdf-synthetic/pdf-synthetic-result.json`：darwin arm64 `passed: true`、`inkByPage: [2903, 2947]`、各负例与恢复标志全 `true`。
  - 这证明 Helvetica 字体回退（`useSystemFonts:true` + `GlobalFonts.register` 的 `'sans-serif'` 等别名）在 `PdfDiagnostics` 下不会产生阻断性错误码，`ledger.blocker === undefined` 与 preview `errors` 检查均可满足。
- **负例依赖 `manifest.files` 全量 sha256 校验（已核实）**：如审核提示所述，负例不依赖 Helvetica 是否读取 `GBK-EUC-H.bcmap`。
  - `runPdfTask` 第一行（`engine.ts:24`）即 `await loadPdfResources(appRoot)`，在任何 PDF 解析前执行；`novel-import-pdf-resources.ts:17` 遍历 `Object.entries(manifest.files)` 做 `regular(join(base,path),...)` 与 sha256 比对。
  - 缺失负例（`rename` 走原文件）：`lstat` 抛 `ENOENT` → `loadPdfResources` catch 统一抛 `Error('PDF_RESOURCE')`。
  - 损坏负例（`writeFile` 写入 `'corrupt PDF resource'`）：`lstat` 通过但 sha256 不等 → 同样抛 `Error('PDF_RESOURCE')`。
  - `novel-import-pdf-worker.ts` catch 把 `error.message==='PDF_RESOURCE'` 映射为 `{type:'failed', code:'resource-missing'}` 并 `postMessage`、`parentPort.close()`。该错误发生在 `runPdfTask` 的 `try/finally`（`diagnostics.seal()`）之前且未调用 pdfjs/`console`，worker 以退出码 0 干净退出、`output=false`、`diagnosticSeal=0`，`runWorker` 正常 resolve 该 `failed` 消息，满足探针断言。
- **Windows 文件锁与目录恢复**：
  - `runWorker` 在 worker `'exit'` 事件后才 settle（`:169-173`），且 `runPdfTask` 返回前已在 `finally` 中 `await loading.destroy()`；资源读取均为 `readFile`（句柄读完即关），不存在 Windows 上文件被占用导致 `rename`/`rm` 失败的问题。
  - `.synth-saved` 临时文件只存在于 child 运行窗口内。`unexpectedPdfjsFiles` 只在父进程 `step='resources'`（child 启动前）与 `step='restore-check'`（child 退出后）执行（`:285`、`:327`），不会扫到 `.synth-saved`。
  - `finally` 先 `rm(cmapPath, {force:true})` 再 `rename(saved, cmapPath)` 恢复原始字节；随后 `restored` 渲染会再次执行 `loadPdfResources` 全量 sha256（实质验证了原文件 hash 已恢复），父进程 `restore-check` 再验证无多余文件。
- **`recursiveRelativeFiles` 相对路径键匹配**：`verify-packaged-pdf-synthetic.mjs:88` 用 `` `${prefix}/${name}` `` 硬编码正斜杠拼接相对键（不用 `relative()` 或 `sep`），与 `profile.files` 的 `cmaps/...`、`legacy/build/...` 键及 `PDFJS_TEXT_FILES`（`LICENSE` 等，`packaging-slimming.mjs:5,110-113`）精确一致，不受 Windows `\` 影响。
- **`child stderr` 为空**：worker `stdout:true, stderr:true` 使 worker 输出走 `worker.stdout/stderr` 流而非 child 的 stderr；worker 内 `PdfDiagnostics.install()`（`novel-import-pdf-diagnostics.ts:25`）接管 `console.warn/error/info/log/debug`，pdfjs `warn()`（`pdf.mjs:6593-6597` 走 `console.warn`）被截获记录；child 自身无多余输出。
- 唯一尚未在 Windows 实跑覆盖的是 `getDocument` 成功后的实际 Skia 光栅化渲染（含原生层是否写 stderr）——这是 `S2` 构建验证中 Windows 包级探针本身要完成的实测项，静态审核未发现会导致其失败的代码或路径缺陷。

### 5. 测试、TDD 证据与构建自洽性核验

- **`PDFS-U06` 无弱化断言、无假阳性放行旧代码**（`tests/unit/packaged-pdf-synthetic.test.ts:174-191`）：
  - 纯新增独立 `test` 块，未改动 `PDFS-U01..U05` 任何内容。
  - 断言方向是收紧：要求脚本含 `cleanedP` 规范化与 `realpathSync.native(cleanedP)`、禁止旧 `const rp = realpathSync(p)`；resources 源码禁止 `+sep`。并补充真实运行时断言：`loadPdfResources(project)` 三个 URL 均以 `'/'` 结尾，且 `${r.cMapUrl}GBK-EUC-H.bcmap` 可读出非空字节——不是纯静态字符串走过场。
- **TAP 数字逐项读取核对，与声明完全一致**：
  - `E/tdd/s2-hotfix-red.tap`：`# tests 6 / # pass 5 / # fail 1`，唯一 `not ok 6 - PDFS-U06 ...`，失败栈位于测试第 177 行 `mappedNodes loop must normalize...` 断言；`ok 1`–`ok 5`（U01–U05）全部通过。
  - `E/tdd/s2-hotfix-green.tap`：`# tests 6 / # pass 6 / # fail 0`，`ok 1`–`ok 6` 全过。
  - `E/tdd/s2-hotfix-release-guest-accept.tap`：`# tests 20 / # pass 20 / # fail 0`。
  - `E/tdd/s2-hotfix-novel-import-pdf.tap`：`# tests 46 / # pass 46 / # fail 0`。
  - `E/tdd/s2-hotfix-novel-import-pdf-source-text.tap`：`# tests 11 / # pass 11 / # fail 0`。
- **`workerHash` 自洽性已核实**：`novel-import-pdf-resources.ts` 被 esbuild 打包进 `dist/main/novel-import-pdf-worker.cjs`（r6 栈中 `runPdfTask` 位于该 `.cjs` 内），故 `S2` 构建后 `workerHash` 会不同于旧证据里的 `52645a7d...`。探针 `:297-300` 是从 `realCopy` 实际读取 `.cjs` 计算 sha256 并与同一 `appCopy` 内的 `dist/runtime-dependencies.json` 比对；`scripts/runtime-dependencies.mjs:74-84` `writeRuntimeDependencyManifest` 在构建期按实际生成的文件计算 sha256 写入 manifest。因此只要 `S2` 走正常完整构建流程，该检查自洽通过。

---

### 一般 / 建议项（均不阻断放行 `S2` 进入构建验证）

1. **【操作前提，非代码缺陷】必须使用 `S2` 全新完整构建产物跑包级探针**：因 `novel-import-pdf-resources.ts` 变更会改变 `novel-import-pdf-worker.cjs` 的内容与 hash，Windows 验证时务必让构建流程完整重跑 bundle 与 `runtime-dependencies.json` 生成（走标准打包流程的新 `win-unpacked`），不要直接拿 S1 残留的 `dist` 或旧 `.staging` 目录只覆盖脚本测试，否则会在 `workerHash` 一致性断言处失败或继续跑旧 worker。
2. **【测试健壮性建议】`PDFS-U06` 前两段源码 `includes` 断言对代码排版敏感**：例如未来把 `cleanedP` 行改成多行格式、或把 `+sep` 写成 `+ sep`/`+sep` 变量别名，静态 `includes` 会误报或漏检。当前其后半段已有真实 `loadPdfResources` 运行时断言兜底，且已验证 RED→GREEN 有效，本次无需修改；后续重构这两处代码时留意同步更新该测试即可。
3. **【证据边界披露建议】最终总结需继续区分 S1 全量回归与 S2 验证证据**：主仓当前正在跑的是 `S1` archive 树的全量回归（`source-snapshot.json:625` 的 `note` 已如实披露这一点）。`S2` 相对 `S1` 含 1 个产品源码文件变更（`novel-import-pdf-resources.ts`，影响 Windows 生产 PDF 与 PDF worker 产物）及 2 个测试/探针脚本文件。`S2` 已有定向 GREEN 证据（PDFS 6/6、novel-import-pdf 46/46、source-text 11/11、release-guest-accept 20/20），待 `S2` 四平台重新构建且 Windows 包级 PDF 探针全绿后，Windows 的两层修复（Layer 1 与 Layer 2）即获得完整端到端实证；报告中不要将 S1 全量回归数字直接表述为 S2 全量回归数字。

### 主代理对第 3 轮审核非阻断项的处置记录

| 序号 | 审核意见摘要 | 主代理处置 |
| --- | --- | --- |
| 1 | 必须用 `S2` 全新完整构建产物跑包级探针，避免旧 `dist`/`.staging` 导致 `workerHash` 不一致 | 采纳为执行硬约束：远端 Phase A `Cb4`（批次 `20261225c`）在 GitHub runner 全新 checkout `Cb4`（非 workflow 文件与 `S2` 逐字节相等，`git diff --name-only S2 Cb4` 精确为 4 个 `WORKFLOW_DIFF_PATHS`）执行 `npm ci` 与 `npm run package` 全量重构建 bundle 和 `runtime-dependencies.json`；本地 Mac arm64/x64 在全新 `git archive S2` 树 `W/mac-arm64`/`W/mac-x64` 全量重建；最终四包均在 `S2` 上重建并跑 `verify-packaged-pdf-synthetic.mjs`（含 `workerHash` 与运行时清单一致性断言）。`20261225b` 在 `S1` 上构建的 Linux 包不作为最终交付，统一改用 `S2` 同源产出的 `20261225c` 四包。 |
| 2 | `PDFS-U06` 静态 `includes` 对代码排版敏感（非阻断，运行时断言已兜底） | 记录为已知测试维护注意事项；为保持已验证的 `S2` 快照稳定，不再为非阻断格式泛化引入 `S3`。`PDFS-U06` 后半段保留 `loadPdfResources` 真实运行时 URL 尾缀与文件可读断言，RED/GREEN 已在隔离树实证。 |
| 3 | 最终总结必须区分 `S1` 全量回归数字与 `S2` 验证证据，不得混称 | 采纳：在 `S1` 全量回归跑完后，于 fresh `W/reg-new-s2`（`git archive S2`）执行 `verify-s2-delta.mjs`（命令目录、两次 tsc 对 `base` 与 `S1` 签名集对比、7 文件定向套件含 `PDFS-U06` 预期 65 项、PDF 引擎与源文本单测、worker bundle 哈希变化断言），结果写入 `E/full-regression/s2-delta-verification.json`；`05-verification.md`/`06-summary.md` 显式写明 `regression-summary.json` 的 `fullRegressionGreen` 是 `S1` 冻结树上的公式计算值，`S2` 证据单独列报，绝不把 `S1` 全量计数表述为 `S2` 全量计数。 |
