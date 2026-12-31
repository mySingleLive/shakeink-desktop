# 02 计划独立审核记录（第 3 轮复核与 F3 修订确认）

审核方式：独立子代理（恢复审核上下文，`subagent_type: plan` 只读复核）。审核对象为 `02-plan.md` v2.1（基准 SHA-256 `05d878a2433264a9ada8ce015c44e363fb9db4e424f161c20b80712c90def945`）。以下为第 3 轮复核原文（原样保留），其后记录 F3-1/2/3 修订及审核代理的最终通过确认。

---

# 第 3 轮快速聚焦复核报告

复核范围：已用只读 `Read` 完整读取 v2.1 `02-plan.md` 全文（本次读到 1143 行正文内容，行号引用均以此文本为准）并对照源码与 GitHub 官方 REST 文档核查。无 Bash 环境，未重算文件字节 SHA-256；全程未改文件、未构建、未启动 VM。

---

## 1. 总体结论

**不通过（仅剩 3 处纯文本机械替换即可消除的确定性运行失败点；第 2 轮 RB1–RB9 与 N1–N8 本体均已在 v2.1 正文落实）。**

这 3 处都属于「计划里写了会导致必抛错/必不匹配的具体表达式」，会分别让 CI `gate`/本地 run 轮询定位不到 run、合成 PDF 脚本必抛 `ReferenceError`、CI 静态检查脚本找不到 import 模块。修改方式只有固定字符串替换，不涉及任何架构、门禁数值或产品代码变动。主代理按第 2 节三段「精确替换文字」原样替换、贴出替换后对应行做一次极简定点核对（或全量 grep 确认旧写法 0 残留）后，即可视为通过本轮审核，进入 `03-tests.md` 编写与独立用例审核。

### 第 2 轮 RB1–RB9 逐项确认（均针对 v2.1 正文）

| 审核项 | 是否确认解决 | v2.1 正文证据与核实说明 |
|---|---|---|
| RB1 musl 识别 | **已解决**（下方补充确认） | §3.1 第 2 项（`:54-69`）给出 `muslPackageName`/`keepsOptionalPackage` 代码与 `SLIM-U05b`。真实 musl 包名均命中（`sharp-*-linuxmusl-x64` 命中 `/linuxmusl-/`，`canvas-linux-x64-musl` 命中 `/linux-.+-musl$/`）；glibc 包（`sharp-linux-x64`、`libvips-linux-x64`、`canvas-linux-x64-gnu`）不命中；`{os:['linux']}`/`{}`/`{libc:[]}`/`{libc:'musl'}` 因 `name` 缺失均返回保留 `true`，SLIM-U05 旧断言全部兼容。§5.3 `package-linux` 门禁（`:579-582`）与 §9 门禁 B（`:1113`）一致。 |
| RB2 Windows NSIS PE machine | **已解决** | `:156-158` 仅对安装后 `launchPath` 硬断言 `0x8664`，安装器只查 `MZ`/`PE\0\0` 并记录 `installerPeMachine`（允许 `0x014c`/`0x8664`）。 |
| RB3 Linux 系统库正对照 | **已解决** | `:132` 为 `length > 20` 且基库正则命中 `>= 1`，Linux `libc.so.6` 单条命中即通过，单测覆盖该场景。 |
| RB4 缓存反斜杠与 wrapper | **已解决**（下方补充确认） | `:134-136` 原文确为 `k.replaceAll('\\', '/')`（单反斜杠字符字面量），`:139` 单测断言 Win 键得 1。`:228-240` wrapper 完整设置 `wrapper.__shakeinkWasTemporary = true` 并自恢复 `original`，`:243` `restored` 取实际返回值断言后入报告。 |
| RB5 Win11 写盘时序与扁平清单 | **已解决** | `v.cmd`（`:849-857`）在 `powershell` 后只执行 `shutdown`；`probe.ps1` `finally`（`:870-874`）严格按 `probe-exit.txt` → `out-SHA256.json` → `_DONE` → `exit`（在 finally 后），`_DONE` 后无任何写文件语句；`:867` `--evidence` 传 `$out`（全文件无 `out/guest` 残留），`:872` 断言 `$out` 无子目录；本地集合公式（`:907` 减 `{out-SHA256.json, _DONE}`）与 §7.3 远端自排除公式（`:1042-1043` 减 `{evidence-sha256.json}`）均正确。逐项核对远端 `evidence/` 写入物全部扁平在根下：`pre-checks.log`、`pre-check.exit`、`paths.json`、`verify-input.json`、`artifact.json`、`os-pre-check.json`/`install-check.json`/`os-release.txt`（pre 里 DMG、挂载点、app 均建在 `$RUNNER_TEMP` 其他目录），`guest-accept.json`、`os-info.json`、`vm-first.png`、`vm-reopen.png`（guest 脚本仅写这 4 个文件名到 `--evidence`），`guest-run.exit`、`guest-run.log`、可选 `guest-run-error.txt`——文件名互不冲突、全在 `evidence` 根下，清单生成后无任何步骤再写 `evidence/`。 |
| RB6 workflow 4 路径与 `B_GIT` | **已解决** | `release-020-build.yml` 全文仅出现在禁令/「不在其中」断言（`:479,961,965`），无创建处；`WORKFLOW_DIFF_PATHS` 4 路径在 §5.3.0（`:472-477`）与 §6（`:965`）一致；`B_GIT` 只用 `read-tree`/`update-index`（`:949,956,961,972,1000`，`:949` 明令禁 `git rm`/`git add`）；`push_orphan_dir` 里的 `git add`（`:522`）在 `git init`（非 `--bare`）临时工作仓内，合法；跨树断言已改为 `-z` 列表 + JS/Python 谓词（`:977`）。 |
| RB7 sparse 清单 | **已解决** | §5.5.3 主 checkout（`:678-684`）含 `/package.json`、`/package-lock.json`、两个脚本与 `/.release-input/verify-input.json`（Mac 加 `.vm-input`）；retry target（`:995`）替换为 `retry-input.json` 且保留其余项；`gate`/`retry-gate`/`retry-select` 无需 lockfile，sparse 与其实际读取一致。 |
| RB8 所有 job `if`/`name`/权限/`needs` | **已解决** | §5.3.0（`:488-494`）强制每个 job 写 `if` 与 `name:`；`gate`（`:638`）与 `retry-gate`（`:990`）均有 `contents: write`；gate 分支名统一为 `...-r1-gate`（与 `:925,1027` 一致），retry gate 分支名与 `:926,1028` 一致；两者都生成 `evidence-sha256.json`；retry 8 个输出键全下划线（`:988-989`），target job 显式 `needs: [retry-select, retry-gate]`，`runs-on` 与 job `if` 只引用合法 `needs` 上下文与下划线键，未选中 target 由 job `if` 直接 `skipped` 且 §7（`:1002,1064`）一致预期 `skipped`。 |
| RB9 `mid`/`median`/超时/退出/`armReal`/PDF | **部分解决** | `mid`/`median`/`tukeyHinges`/`summarizeSamples` 已自洽（`:117-120`，负差值走 `mid` 无正数限制、固定真值例正确）；`measureRun` `armReal` 独立且传给 `checkRuntimeIdentity`（`:194,199`）、先 `getAppMetrics` 与 OS 采样再 `bootstrap`（`:201-205` 两句顺序一致）、`timeout: readyTimeoutMs`（`:195`）、launch 后立即注册 `exitPromise` 且退出后 `app.close().catch`（`:196,208`）均已解决；`ink > 1000` 与 LICENSE 常量单值冻结（`:282-283`）。PDF 段仍有未定义标识符，见阻断项 F3-2。 |

补充确认你点名的两个运行时事实：
- **`skipped` 与 `removedPackages` 的 `path` 字符串完全一一对应**：`runtime-dependencies.mjs:13` 定义统一转换 `slash = p => p.split(sep).join('/')`；`:179` 的 `skipped.push(slash(relative(appRoot, candidate.path)))` 与 `:204` 的 `removed` `.map(path => slash(relative(appRoot, path)))` 使用同一转换函数；`:308-311` 直接遍历 `[...new Set([...result.removed, ...result.skipped])]` 把该原字符串作为 `removedPackages[i].path`（`bytes` 在删除前 `treeBytes` 算好）。所以 v2.1 `:580` 的 `removedPackages.find(x => x.path === p)` 字符串完全相等，Win/Linux 均可命中。
- **`Module._cache` 与 `sharpCacheEntries > 0` 在 Win/Linux/mac 都成立**：
  - `beforeRaw` 内只 `Object.keys(mod._cache)` 枚举已加载键，不触发任何模块加载，不会意外加载 sharp（`:222`）。
  - `desktop/shared/sharp.ts:8-10` 的 `loadSharp` 用动态 `await import('sharp')`；`sharp/package.json:111-112` 声明 `"type": "commonjs"`、`"main": "lib/index.js"`，Node ESM 加载 CJS 包会走 CJS 加载器并把 `.../node_modules/sharp/lib/index.js` 等模块写入 `Module._cache`（该路径必含 `/node_modules/sharp/`）。`build-desktop.mjs:12` `packages: 'external'` 保证 `sharp` 不被打内联而是外部加载。703 在同样的 `loadSharp` 懒加载代码的优化包 `local-arm64-SHWOYp` 上已实测主进程缓存从 0 变为 14 条（`docs/703-package-slimming-verification.md:53`）。Windows/Linux 的 `chooseAvatar` 同样在 `desktop/main/index.ts:918` 主进程 IPC 调 `avatar-assets.ts:171` 的同一个 `loadSharp()`，同一路径跨平台成立。

N1–N8 其余项核实：QEMU Win11 `args` 数组（`:882`）`'cocoa,zoom-to-fit=on'` 为纯 ASCII 无西里尔字符混入，pflash unit 0/1 参数顺序与 `start.sh:18` 一致；`push_orphan_dir`（`:508-532`）子 shell 函数、`GIT_CONFIG_VALUE_0` 行尾单个反斜杠续行完整无多余字符；`S` `newFiles` 列表逐项清点恰为 **16 项**（`:319-325`），其中 12 个既有未跟踪文件已用 Glob 核实全部存在，另 4 个为本批 TDD 新建脚本/测试，冻结在 TDD 之后执行故 16 项齐全；`:326` 非 `docs/` 未跟踪集合硬断言与 `newFiles` 排序深比较，安全自校验。`measure-package-size.mjs` 输出字段已核实确为 `logicalBytes` 与 `fileCount`（`scripts/measure-package-size.mjs:148,150`），与 `:426` 一致。

---

## 2. 剩余阻断项（仅 3 项，全部为固定文本替换）

### F3-1：REST `workflow_runs[].path` 带 `@ref` 后缀，4 处严格比较必不匹配 → 本地定位不到 run 且 CI `gate` 必失败

**证据**
- GitHub 官方 [Workflow runs REST 文档](https://docs.github.com/en/rest/actions/workflow-runs?apiVersion=2022-11-28) 响应示例中 `path` 字段值为 `".github/workflows/build.yml@main"`（含 `@<ref>` 后缀，`workflow_runs` 列表项和单 run 对象同一 schema）。本批在 `build/0.2.0-vm` 上实际返回的会是类似 `".github/workflows/release-020.yml@build/0.2.0-vm"`（或带完整 ref 形式），**不会是裸 `.github/workflows/release-020.yml`**，也不会以 `release-020.yml` 结尾。
- v2.1 受影响位置共 4 处：
  - `:614`：`r.path === '.github/workflows/release-020.yml'`（必 false → 「断言恰好 1 个候选 run」必抛错，`ready.json` 写不出）；
  - `:650`（CI `gate`）：`` `path` 以 `release-020.yml` 结尾 ``（必 false → `gate` 失败 → 四个 `verify` 全部不启动）；
  - `:1002`：`path === '.github/workflows/release-020-retry.yml'`（必 false）；
  - `:1015-1018`（§7.1 本地轮询器）：`r.path === 精确workflow路径` 及三条 `path === '.github/workflows/...'`（必 false → Phase A/B 与 retry run 全部定位不到）。

**精确替换文字**
在上述 4 处统一使用辅助取值 `wfFile = r => String(r?.path ?? '').split('@')[0]`（脚本顶部定义一次 `const wfFile = r => String(r?.path ?? '').split('@')[0]`，或直接内联 `String(r.path ?? '').split('@')[0]`）：
- `:614` 过滤条件替换为：`r.head_sha === Cb && r.event === 'push' && String(r.path ?? '').split('@')[0] === '.github/workflows/release-020.yml'`。
- `:650` 中 `` `path` 以 `release-020.yml` 结尾 `` 替换为：`String(run.path ?? '').split('@')[0] === '.github/workflows/release-020.yml'`（断言该等式为 true；若脚本变量名非 `run` 则替换为实际 run 响应变量名，并写明变量名）。
- `:1002` 中 `` `path === '.github/workflows/release-020-retry.yml'` `` 替换为：`` `String(r.path ?? '').split('@')[0] === '.github/workflows/release-020-retry.yml'` ``。
- `:1015` 中 `` `r.head_sha === 目标提交SHA && r.path === 精确workflow路径` `` 替换为：`` `r.head_sha === 目标提交SHA && String(r.path ?? '').split('@')[0] === 精确workflow路径` ``；`:1016-1018` 三条中的 `` `path === '...'` `` 分别替换为 `` `String(r.path ?? '').split('@')[0] === '.github/workflows/release-020.yml'` ``、`... === '.github/workflows/release-020-verify.yml'`、`... === '.github/workflows/release-020-retry.yml'`（保留原有 `:1015` 的 `head_sha` 条件）。说明一句「REST `workflow_runs[].path` 形如 `.github/workflows/x.yml@<ref>`，故先按第一个 `@` 截取前缀再与精确文件路径比较，兼容带/不带后缀」。也可额外同时核对 `r.workflow_id`/`r.name` 不作主判据，不必加。

### F3-2：§3.4 合成 PDF 父进程使用未定义标识符 `scriptRealPath` 与 `workerHash`（照字面写必抛 `ReferenceError`）

**证据**
- 全文件 grep 确认 `scriptRealPath` 只在 `:294` `spawnSync(process.execPath, [scriptRealPath, ...])` 出现一次，§3.4 从未给它赋值。
- `:307` 父进程结果对象写 `fontAndLicenseVerified: true, workerHash, pageCount: ...`（JS 属性简写 `workerHash`），但父进程作用域没有 `workerHash` 变量；child stdout JSON（`:306`）也不含 `workerHash` 字段。执行到该行必抛 `ReferenceError: workerHash is not defined`，被外层 `catch` 捕获写成 `passed:false` 并退出码 1 → Win/Linux CI 包级门禁与本机双架构 Mac 探针全失败。`evidence` 标识符在 `:294`/`:307` 使用，也应显式绑定到 `--evidence` 解析值（避免与 child 形参混写）。

**精确替换文字**
1. 在 `:285`「父进程步骤（`main()` 正常模式）」开头第 1 步（`:286`）句首补写局部变量定义：
   `在进入步骤前先显式绑定父进程局部常量：const options = parseArgs(...); const appRoot = await realpath(options.appRoot); const project = await realpath(options.project); const evidence = resolve(options.evidence); const scriptRealPath = await realpath(process.argv[1]);（此后下文 appRoot/project/evidence/scriptRealPath 均指这四个已定义常量，child 分支内同名参数各自独立解析，互不引用）。`
   （若 `parseArgs` 已在外层返回 `options`，直接写 `const { appRoot: rawAppRoot, project: rawProject, evidence: evArg } = options` 再赋 `appRoot/project/evidence`，保证四个名字在父进程作用域已定义即可。）
2. 把 `:292` 句（worker 哈希核对）替换为：
   `父进程计算 const workerHash = createHash('sha256').update(await readFile(join(appCopy, 'dist/main/novel-import-pdf-worker.cjs'))).digest('hex')，断言其等于 dist/runtime-dependencies.json 中 path === 'dist/main/novel-import-pdf-worker.cjs' 对应 entry 的 sha256（变量 workerHash 保留供步骤 7 使用）。`
   这样 `:307` 的 `workerHash` 属性简写引用的是步骤 3 已定义的父进程常量，`scriptRealPath` 引用步骤 1 已定义常量，`:294` 的 `evidence` 也已定义；child（`:295-306`）内部如需 `workerHash` 自行计算或不用，父进程不依赖 child 返回该字段。PNG 文件名 `synthetic-page-1.png`/`synthetic-page-2.png` 与父进程 JSON `pdf-synthetic-result.json` 无冲突（已核对，无需改）。

### F3-3：写在 `$RUNNER_TEMP` 下的 Node 检查脚本使用相对 `./scripts/...` import 会解析到 `$RUNNER_TEMP/scripts/...` 而 ENOENT

**证据**
- `:554` 与 `:575` 把包级静态检查脚本写到 `$RUNNER_TEMP/check-win-pkg.mjs` 和 `$RUNNER_TEMP/check-linux-pkg.mjs`（位于 workspace 之外）；`:583` 明确写了 `import ./scripts/release-guest-accept.mjs`，`:559` 写「从 `scripts/runtime-dependencies.mjs` 与 `scripts/inspect-packaged-app.mjs` import」。在 ESM 中，无论静态 `import` 还是动态 `import('./scripts/...')`，相对 specifier 都相对**当前模块文件所在目录**解析，不相对 `process.cwd()`，因此会去找 `$RUNNER_TEMP/scripts/...`（不存在）而必抛 `ERR_MODULE_NOT_FOUND`。

**精确替换文字**
在 §5.3 `package-win` 第 5 步（`:557` 静态/依赖门禁脚本开头）与 `package-linux` 第 4 步（`:578` 静态/依赖门禁断言开头）各插入一条统一规则（并替换 `:583` 的 `` import `./scripts/release-guest-accept.mjs` `` 写法）：
`位于 $RUNNER_TEMP 的检查脚本 import 工作区内模块时，一律用绝对 file URL 动态 import（禁止相对 './scripts/...' 或静态相对 import）：const ws = process.env.GITHUB_WORKSPACE ?? process.cwd()；先断言 realpathSync(process.cwd()) === realpathSync(ws)（或直接用 join(ws, ...) 不依赖 cwd），并写 const imp = rel => import(pathToFileURL(join(ws, rel)).href)（pathToFileURL 从 node:url import、join 从 node:path import）；所需模块分别为 await imp('scripts/runtime-dependencies.mjs')、await imp('scripts/inspect-packaged-app.mjs')、await imp('scripts/release-guest-accept.mjs')（取其中导出的 verifyRuntimeDependencies、verifyPackagedDependencies、evaluateAppImageXzHeader 等函数）。`
`:583` 原文中的 `` import `./scripts/release-guest-accept.mjs` `` 相应改为 `` `const { evaluateAppImageXzHeader } = await imp('scripts/release-guest-accept.mjs')` ``（或同义表述，严禁在 `$RUNNER_TEMP` 脚本内出现 `'./scripts/` 字符串）。

---

## 3. 非阻断小建议（仅 4 条，不影响本轮阻断项清除结论）

1. `:648` `gate` 脚本 `stdout/stderr` 用 `tee` 写入 `$RUNNER_TEMP/gate-evidence/` 前，显式加一步 `mkdir -p "$RUNNER_TEMP/gate-evidence"`（或 bash 执行模板先 `mkdir -p` 再 `tee`），避免目录不存在导致 `tee` 打不开文件。
2. `:245` `report.sharpLazy.after` 中 `systemOk: true` 字面量按同句要求改为实际计算变量（先 `const systemOkAfter = hasSystemModulesPositiveControl(afterRaw.sharedObjects); assert.equal(systemOkAfter, true)` 再存 `systemOk: systemOkAfter`），与同句「存实际计算变量值」保持一致。
3. 本地 Win11 宿主读回判定 `:913` 读取 `install-check.json` 与 `guest-accept.json` 时包在 `try/catch` 内：任一文件缺失或 JSON 解析失败时判 `readbackComplete` 仍为 true（若 FAT 哈希全过）但验收条件为 false → `status = 'failed'`（如 FAT 清单/哨兵本身缺失才判 `readbackComplete: false`），避免脚本未捕获异常而丢失已读回证据。
4. `03-tests.md` 编写时把上述 F3-1 的 `String(r.path).split('@')[0]` 解析、F3-2 的结果对象字段齐全性（`workerHash` 64 hex 非空断言加入 `pdf-synthetic-result.json` 校验）和 F3-3 的绝对 `pathToFileURL` 导入方式写进对应用例断言，防止后续实现漂移。

完成 F3-1、F3-2、F3-3 三处替换并贴出对应修改行做极简定点确认后，本轮审核结论即转为**通过**，无需再做全文复审。

---

## F3-1 / F3-2 / F3-3 修订记录（主代理执行）

主代理按第 3 轮给出的精确替换文字应用了 F3-1、F3-2、F3-3 及全部 4 条非阻断建议，替换脚本对每个 `old` 串断言出现次数为 1 后执行，并运行了无残留断言（`r.path === '.github`、`` `path` 以 `release-020.yml` 结尾 ``、`import `./scripts/`、`childOutDir` 出现次数均为 0）。修订后 `02-plan.md` 为 252,688 字节、SHA-256 为 `cc16e20b5c8d39de648d98e23ab71ef64d8108a2460f171405013cca93fd3fce`。关键落点：

- F3-1：`wfPath = r => String(r?.path ?? '').split('@')[0]` 统一用于 run 的 workflow 路径比较（§5.4 本地 producer 过滤、§5.5 CI `gate` 内 `String(run.path ?? '').split('@')[0]`、retry `Cr` run 判断、§7.1 轮询器 `wfPath(r)`）。
- F3-2：父进程在进入步骤前绑定 `appRoot`/`project`/`evidence`/`scriptRealPath` 四个局部常量；步骤 3 在父进程 `try` 作用域内计算 `const workerHash`（SHA-256 64 hex），步骤 7 在同一 `try` 作用域内引用 `workerHash` 写入唯一结果对象（实现时保持步骤 1–7 在同一 `try` 块内）。
- F3-3：`$RUNNER_TEMP` 下检查脚本统一以 `const ws = realpathSync(process.env.GITHUB_WORKSPACE); const imp = rel => import(pathToFileURL(join(ws, rel)).href)` 绝对 file URL 动态 import 工作区脚本。
- 4 条非阻断项：gate `tee` 前先 `mkdir -p "$RUNNER_TEMP/gate-evidence"`；`sharpLazy` 的 `systemOk` 存 `systemOkBefore`/`systemOkAfter` 计算变量；本地 Win11 读回验收条件包在独立 `try/catch` 内；`03-tests.md` 纳入 `wfPath` 的 `split('@')[0]`、`workerHash` 结果字段断言与 `imp` 绝对 file URL 导入检查。

## 审核代理极简定点确认原文

**通过。**

已只读抽查 `02-plan.md` 对应行（读到全文共 1144 行；本环境无 Bash，未重算 SHA-256，但所读行内容与你贴出的修改后原文一致）：

- **F3-1**：`:615`、`:651`（已明确 `run` 为 fetch 返回的 run JSON 对象）、`:1003` 均改为 `String(...path ?? '').split('@')[0] === ...`；`:1016` 定义 `wfPath` 并在 `:1016-1019` 三条过滤统一使用 `wfPath(r)`。grep 确认旧写法 `r.path ===`、`` `path` 以 `release-020.yml` 结尾 `` 等残留计数为 0。
- **F3-2**：`:286` 显式定义父进程局部常量 `appRoot`/`project`/`evidence`/`scriptRealPath` 并说明 `options` 来源；`:293` 在父进程步骤 3 定义 `const workerHash`（与步骤 7 同在主 `try` 块作用域内，步骤 7 的 `workerHash` 简写可直接引用，child 为独立子进程无冲突）；`:295` `spawnSync` 参数均已定义。
- **F3-3**：`:558` 在脚本顶部静态导入 `node:*` 内建模块并定义基于 `ws` 绝对路径的 `pathToFileURL` 动态 `imp`，`:560`、`:583`、`:584` 全部通过 `await imp('scripts/...')` 加载，无 `$RUNNER_TEMP` 脚本相对 `./scripts/` 导入残留。

4 条非阻断建议亦已落实（如 `:649` `tee` 前先 `mkdir -p "$RUNNER_TEMP/gate-evidence"`）。方案审核至此通过，可按 `AGENTS.md` 顺序进入 `03-tests.md` 测试用例编写与独立用例审核（审核记录可落盘为 `02-plan-review-3.md` 或在批次文档中注明三轮结论链）。

---

**审核结论链汇总**：第 1 轮「不通过」（B1–B8、M1–M8、S1–S7）→ 第 2 轮「不通过」（RB1–RB9、N1–N8）→ 第 3 轮定点确认 **通过**（审核基准最终文件 SHA-256 `cc16e20b5c8d39de648d98e23ab71ef64d8108a2460f171405013cca93fd3fce`）。计划阶段完成，进入测试用例编写与独立用例审核。
