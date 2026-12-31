# 02 计划独立审核记录（第 2 轮复审）

审核方式：独立子代理（恢复第 1 轮审核上下文，`subagent_type: plan` 只读审核）。审核对象：`02-plan.md` v2（SHA-256 `27ab783d38a3deaf39d7887478177ed5d7e0a9cea1513e66c94cccd414f61009`）。以下为子代理返回原文（原样保留），其后为主代理核实与修订说明。

---

# 第 2 轮独立方案复审报告

审核基准与方式说明：已用只读 `Read` 完整读取 v2 `02-plan.md` 全部 701 行、`02-plan-review.md` 末尾处置表，并重新核对相关源码、`tests/packaging/` 与 `tests/unit/` 打包测试全文、npm `@npmcli/arborist` 源码与 GitHub Actions 官方文档。本环境无 Bash，**无法重算文件字节 SHA-256** 与给定的 `27ab783d…` 做程序比对；下文所有行号引用均对应本次读取的 701 行全文版本。全程未修改文件、未构建、未启动 VM（另通过 `FetchURL` 只读抓取了 GitHub 官方 contexts 文档核实 `runs-on`/`if` 上下文规则）。

---

## 1. 总体结论

**不通过（已非常接近通过：第 1 轮大部分问题在 v2 中真正解决，但仍有 9 个会导致确定性 CI/来宾失败、musl 漏裁或本地 Win11 读回失败的阻断点，需定点替换文字与小改一处 703 规则后复审确认）。**

第 1 轮阻断项与 v2 新设计的复核概览：

| 审核项 | v2 位置与复核结论 |
|---|---|
| B1 Linux 路径/HTTP/按钮/pid | **已解决**：§3.3.3（`02-plan.md:126-136`）公式与 `release-vm-smoke.mjs:19-35,159,166` 一致；`launchPath = await realpath(--executable)` 统一传给 `spawn`/`_electron.launch`/断言；`image === launchPath`、`dirname(identity.executable) === identity.appDir` 正确；HTTP 统一 `/^https?:/i` 且为 0；账号按钮 `.first()`；`identity.pid === app.process().pid` |
| B2 installer/executable 分平台哈希 | **已解决**：`02-plan.md:117-121` 仅 Linux 断言 `executableSha256 === installerSha256`（同/复制路径均成立），Win/mac 不断言相等；局部变量分离。另发现新的 NSIS PE machine 误断言，见 RB2 |
| B3 matrix 输出/`BUILD_COMMIT`/sparse cone/setup-node | **大部分解决**：取消 matrix、拆 `package-win`/`package-linux` 独立 job；采用两阶段 `Cb` 构建、`Cv` 验收；`BUILD_COMMIT` 显式传入；`setup-node` 在 verify 内；`sparse-checkout-cone-mode: false`。但 `verify` sparse 清单漏文件，见 RB7 |
| B4 提交拓扑与重试不重打包 | **拓扑方向已解决**：`Cb` 单父 `R0`、`Cv` 单父 `Cb`、`Cr` 快进只改 `retry-input.json`，无 CI 步骤 checkout `ref: S`（已 grep 全部 checkout 确认）；重试独立 workflow 固定哈希不重打包。但 workflow 文件 4/5 路径集合自相矛盾与 `git diff --quiet` 排除不全，见 RB6 |
| B5 全量回归环境与顺序、主仓零污染 | **已解决**：§2 清理后主仓不跑 generate/build/test/package；§4.2 隔离树完整构建输入；签名 `.app` 打包测试移到阶段 3.5（arm64 签名包后用例门禁），§5.1 串行规则与 §5.4/§6 前置确保 Mac 包未测完不会写 `ready.json`/推 `Cv`（顺序自洽） |
| B6 打包 env/project/arch、`package-origin.json`、PDF 探针 | **基本解决**：三 env 齐设跑单次 `test:package`、NI-PDF15 走官方 harness 真实产 `package-origin.json`、PDF 递归相对路径与 worker `postMessage` 字段/`diagnosticSeal`/字体哈希路径/私有页 PNG 删除均正确。残留步骤顺序重复段落与小笔误见 N7/N8 |
| B7-A 本地 Win11 FAT/Node+Playwright/键码/QEMU/自动登录 | **大部分已解决且核实可行**：QEMU 参数完整列表（`:575`）逐项核对 `start.sh:18` 无遗漏（含 `-L`、`ppi=off`、`usb-kbd`、`vars-ms.fd`、NVMe `bootindex=1`、FAT 无 `bootindex`、TPM 副本不含 `.lock`、独立 `swtpm` socket <104 字符）；Playwright `1.63.0` 已读 `package.json` 核实仅依赖 `playwright-core@1.63.0` 且两者均无 `optionalDependencies`（`playwright-core` 依赖声明为空），纯 JS `_electron` 跨平台拷贝成立；`qmpKeySequence` 返回结构（每次 send-key 的 keys 数组，chord 同数组）与映射字符覆盖 Run 命令全部字符；`.cmd`/`.ps1` 纯 ASCII+CRLF 方案好。但 FAT 读回时序与 `--evidence` 有 2 处确定性矛盾（RB5）、sharp 缓存键替换与 wrapper 片段有 bug（RB4） |
| B8 token/orphan 浅拉/前置输出证据/main guard/`S` 审计 | **大部分已解决**：`GIT_CONFIG_KEY_0/VALUE_0` 环境变量传 `extraheader` 避免 token 进 argv 与 `.git/config`、临时 repo 在 `mktemp -d`、不设 remote、固定 `github-actions[bot]` 身份；本地浅拉显式 SSH URL + 独立 ref 不用共享 `FETCH_HEAD`；`isMain` 守卫齐全；`S` 用显式白名单 + 密钥/大小扫描，9 个 `desktop`/`src` 路径已核实（7 个 `desktop` 调用文件 + `src/lib/services/scene-image.ts` + `desktop/shared/sharp.ts` = 9 路径） |
| M1–M8 | 主体均已落实；残留：纯函数 `tukeyHinges`/`median` 内部矛盾等（RB9）、musl 真实元数据漏裁（RB1）、`hsqs` 4096 步长漏检风险（N4） |
| S1–S7 | 均已落实（SLIM-U14 位置、动态 pdfjs 计数、远端分支删除精确名单保留 evidence、`commit-tree` 固定 noreply 身份、`package-static-win32-x64.json` 精确名且不进 `apple/`、禁 `<<` 占位、socket <104 与 pid 锁检查） |

### 对 B9（内存与体积门禁）、B10（门禁 E 与三层基线）的明确确认

- **B9（对应 M1 落点）**：v2 §3.3.1（`:78,86-94`）、§3.3.5（`:149,155,162`）、§3.3.8 适用范围表（`:194-205`）与 §9 门禁 B/D（`:677,684`）已覆盖我原意的全部要点：唯一判据指标 `sum(app.getAppMetrics().workingSetSize)`、OS PSS/RSS/Private 仅辅助、奇数 `--pairs` 且默认 5、`pairDiffs[k]` 按对索引配对、`regressed` 用唯一 `pairedMedianDiffKiB` 且两条件同时严格 `>`（边界 `==` 不算退化写明了）、测量前冻结的 6 环境适用表（含本地 Win11 基线条件强制的明确分支）、体积阈值去掉了「左右」（Mac ≥110 MiB 且 ≥15% 同脚本实测基线、四包字节严格小于基线、语言包精确白名单、fresh `verifyRuntimeDependencies.removed` 为空、Linux xz 与块大小检查）。我另核对了 703 实际 `package-static-darwin-arm64.json` 的 227 个 `prunedFiles` 逐项字节求和 = **77,829,680 字节（约 74.22 MiB）**，与平台无关，高于 70 MiB（73,400,320）门禁 **约 4.22 MiB 余量**，`prunedFiles >= 70 MiB` 现实可达。
  - **无额外未写出的独立 B9 原则要求**；需修掉 RB1（否则 Linux musl 判据建立在漏裁之上）、RB9（`median`/`tukeyHinges` 公式边界）与非阻断 N1（960/1120 阈值调整理由一句话）。
- **B10（门禁 E 与三层基线）**：v2 §4.3（`:279-295`）与 §9 门禁 E（`:687-689`）已覆盖同机基线对照（`W/test-base` 核心全量 + 失败文件级基线）、D 类未提交测试改动用 `W/test-base-tests` 区分归因、历史 `regression.json`（路径已写对 `docs/releases/...`）仅作旁证、首轮与复跑分开、禁止把未通过/取消标为通过、区分「包体验收结论」与「全仓既有未通过」。
  - 我第 1 轮未展开写的 2 个补充要求在本轮明确列出（见 N2，非阻断但建议写进计划与 `03-tests.md`）：① `typecheck` 是全项目检查，不能按失败文件子集跑基线，必须在基线树也跑 `typecheck`/`typecheck:foundation` 做诊断签名差集，必要时也在 `W/reg-base-tests` 跑，才能支撑 `:688`「本批新增/修改文件零新增类型错误」；② `acceptance.json` 明确分设 `packageAcceptancePassed` 与 `fullRegressionGreen` 两个布尔字段，并在总结写明存在既有失败时 `AGENTS.md` 字面「全部通过」门禁未满足、本总结属如实披露的验收报告。除此之外无其他隐藏独立要求。

---

## 2. 阻断项（RB1–RB9，必须修改后才能进入实施）

### RB1. 703 `keepsOptionalPackage` 只认 `metadata.libc`，真实 musl 包无 `libc` 字段 → Linux 完全裁不掉 musl，`package-linux` 新增门禁必败

**证据（已用本地源文件与 npm 源码交叉证实）**
- `scripts/packaging-slimming.mjs:59-64`：
  `const libc = metadata?.libc; if (!Array.isArray(libc) || libc.length === 0) return true; return libc.includes('glibc')`。
  `metadata.libc` 缺失时返回 `true`（保留）。
- npm `@npmcli/arborist/lib/shrinkwrap.js:85-106` 的 `pkgMetaKeys` **包含 `'libc'`**（即 `package.json` 有 `libc` 就会写进 lock）。
- `package-lock.json` 全文 grep `"libc"` **0 处命中**；真实 musl 包 lock 条目均无 `libc`：
  - `@img/sharp-libvips-linuxmusl-x64`（`:2584-2599`）、`@img/sharp-linuxmusl-x64`（`:2754-2775`）、`@napi-rs/canvas-linux-x64-musl`（`:3332-3351`）只有 `cpu`/`os`/`optional`，没有 `libc`。
  - 本机已安装的 `node_modules/**/package.json` grep `"libc"\s*:` 也是 **0 处命中**（sharp 自己用 `detect-libc` 依赖按名字选包，见 `node_modules/sharp/package.json:143,157-166`，不靠 `libc` 字段）。
- 后果链：`ubuntu-22.04` 上 `npm ci` 按 `os:linux, cpu:x64` 安装全部 musl 可选包 → `prunePackagedDependencies` 中 `keepsOptionalPackage` 对它们全部返回 `true` → 全部 `kept`、`skipped = []` → musl 库原样留在 AppImage（违反瘦身目标）→ v2 `package-linux` 硬门禁 `skipped.length > 0` 与 musl 字节 ≥40 MiB（`02-plan.md:412`、`:677`）**必然失败**（在构建完成后才发现）。703 的 SLIM-U05 测试全部使用手工写有 `libc:['musl']` 的合成 metadata（`tests/unit/package-slimming.test.ts:275,277,298`），所以从未暴露真实包无 `libc` 的问题。

**修改建议（可直接替换文字/代码）**
1. 在 §3.1 改动白名单中显式增加一项：修复 `scripts/packaging-slimming.mjs` 的 `keepsOptionalPackage`（该文件本就在 `S` 的 `newFiles` 白名单 `:248` 内，不新增 `S` 路径；mac/Win 因 `libcDecision.applied === false` 第一行即返回 `true`，对 Mac/Win 包行为零影响，也不触碰 `desktop`/`src` 9 路径断言）。规则替换为：

   ```js
   export function keepsOptionalPackage(metadata, {targetPlatform, hostLibc}) {
     if (!libcDecision({targetPlatform, hostLibc}).applied) return true
     const libc = metadata?.libc
     if (Array.isArray(libc) && libc.length > 0) return libc.includes('glibc')
     const name = typeof metadata?.name === 'string' ? metadata.name : ''
     const base = name.slice(name.lastIndexOf('/') + 1)
     // Real sharp / @napi-rs/canvas musl variants declare no `libc` field; identify by package naming.
     if (/linuxmusl-/.test(base) || /linux-.+-musl$/.test(base)) return false
     return true
   }
   ```

   已核对既有 SLIM-U05 全部断言**不受影响、无需改既有断言**：`package-slimming.test.ts:301` 的 `{os:['linux']}`、`{}`、`{libc:[]}`、`{libc:'musl'}` 均无 `.name` → `base=''` → 返回 `true`；`musl` 夹具包名无 `linuxmusl-`/`linux-...-musl` 且自带 `libc` → 走首分支。
2. 在 `tests/unit/package-slimming.test.ts` **追加**新用例（建议编号 `SLIM-U05b`，`S` 的 `newFiles` 已含该文件）：用 `package-lock.json` 中真实 metadata 形状（无 `libc`，`name` 分别为 `@img/sharp-libvips-linuxmusl-x64`、`@img/sharp-linuxmusl-x64`、`@napi-rs/canvas-linux-x64-musl`）断言 `keepsOptionalPackage(...) === false`（glbic Linux），且同 metadata 在非 Linux/glibc 下为 `true`；断言 `@img/sharp-linux-x64`、`@img/sharp-libvips-linux-x64`、`@napi-rs/canvas-linux-x64-gnu` 为 `true`；并在 `prune` 夹具中用 `sharp`/`canvas` 形态的 `optionalDependencies` 跑通 `prune` 确认 musl 删除、`keptOptional > 0` 不触发 line 183 父包失败。
3. `package-linux` 静态门禁补一条终态断言：包内 `node_modules`（含 `@img`、`@napi-rs` scope 目录）所有包目录名中不存在匹配上述 musl 命名的目录（证明 musl 变体确实不在最终包内）；非重叠 `skipped` 字节求和写成 `other !== p && p.startsWith(other + '/')` 排除父包已计的嵌套路径，并断言每个 `skipped` 路径都能在 `removedPackages` 找到对应 `bytes`。

### RB2. Windows 来宾对 `--installer` 断言 PE machine `0x8664` 必败（NSIS stub 可为 32 位 `0x014c`）

**证据**
- `02-plan.md:116`：「读 `--executable` 与 `--installer` 各自 PE machine uint16LE == `0x8664` 证明两者都是 x64 二进制」。
- `scripts/release-vm-artifact.mjs:54-55` 原注释明确写：「The NSIS stub can be 32-bit, so check the installed application architecture in the independent VM test」；该脚本对 Windows `.exe` 安装包只查 `MZ`/`PE\0\0`/NSIS 头（`:71-74`），从不查 `0x8664`。electron-builder NSIS 安装器 stub 常为 x86（`0x014c`）。

**修改建议（替换 `:116` 对应分句）**
Windows 下读取并记录 `--executable` 与 `--installer` 各自 PE machine：硬断言 **`--executable`**（安装后的 `玄印写作.exe`）PE machine `=== 0x8664`；对 **`--installer`** 只断言存在 `MZ` 头与 `PE\0\0` 签名，并记录 `installerPeMachine`（允许 `0x014c` 或 `0x8664`），**不得**断言安装器 PE machine 为 `0x8664`。

### RB3. `hasSystemModulesPositiveControl` 要求 ≥5 条正则命中，在 Linux 上通常只有 `libc.so` 1 条命中 → 两台 Linux 的 sharp 懒加载检查必败

**证据**
- `02-plan.md:100` 正则 `/ntdll\.dll|kernel32\.dll|libc\.so|libsystem_|AppKit|Foundation|Electron|\.framework\//i` 且要求「至少 5 条匹配」。
- Linux `process.report.getReport().sharedObjects` 来自 `dl_iterate_phdr` 的映射路径（`/lib/x86_64-linux-gnu/libc.so.6`、`libm.so.6`、`libpthread`/`libgtk-3.so.0`、`libnss3.so` 等）：其中匹配该正则的基本只有 `libc.so.6`（1 条）；Linux Electron 主二进制名是 `shakeink`（非 `Electron`），无 `.framework/`、无 `ntdll`/`libsystem`。即使数组长度 >20 满足，「≥5 条匹配」也会判 `false` → `02-plan.md:169` 断言 `=== true` 在 GitHub Ubuntu 与本地 Ubuntu 两台 Linux 上**必失败**。

**修改建议（整体替换 `:100` 函数规格）**
```js
export function hasSystemModulesPositiveControl(sharedObjects) {
  if (!Array.isArray(sharedObjects) || sharedObjects.length <= 20) return false
  const baseLib = /ntdll\.dll|kernel32\.dll|libc\.so|libsystem/i
  return sharedObjects.filter(p => typeof p === 'string' && baseLib.test(p)).length >= 1
}
```
原理：`length > 20` 保证映射表非空且规模符合真实 GUI 进程；`libsystem`（大小写不敏感，覆盖 macOS `libSystem.B.dylib` 与 `libsystem_*`）/`libc.so`/`ntdll`/`kernel32` 保证命中真实 C 运行库/内核库（Windows 有 `ntdll`+`kernel32` ≥2，macOS 多个 `libsystem` ≥1，Linux `libc.so.6` ≥1）。单测增加 Linux 真实形态数组（25 个 `.so` 路径、只有 `libc.so.6` 匹配基库正则）断言返回 `true`，空数组与 25 个无基库数组断言返回 `false`。

### RB4. Windows `sharpCacheEntries` 反斜杠替换多写了一倍；自恢复 wrapper 代码片段未设置标记属性

**证据**
- `02-plan.md:168` Markdown 行内代码写的是 `k.replaceAll('\\\\', '/')`。行内代码不转义反斜杠，JS 源码 `'\\\\'` 是长度为 2 的字符串（匹配连续两个 `\`）。Windows `Module._cache` 键是单反斜杠路径（`C:\...\node_modules\sharp\lib\index.js`），替换不生效，后面的 `.includes('/node_modules/sharp/')` 为 `false` → Windows 上 `after.sharpCacheEntries` 仍为 0，`after.sharpCacheEntries > 0` 断言**必败**。
- `02-plan.md:172` 代码片段直接赋值匿名箭头函数，**没有** `wrapper` 变量也没有 `__shakeinkWasTemporary = true`；而 `:174` 散文声称「采用」带标记方案。若照 `:172` 片段实现，后续查 marker 恒为 `undefined`（碰巧通过恢复检查）但从未验证「刚才替换的确是我标记的那个 wrapper」。
- 顺带确认：v2 放弃 `dialog.showOpenDialog.toString().includes('native code')` 是对的（Electron `dialog.showOpenDialog` 是 JS 包装函数，`toString()` 通常不含 `[native code]`）；用 wrapper 自身属性标记来判断是否恢复是正确的机制。只要 marker 设在 `wrapper` 上而不是 `original` 上，第一次调用后 `dialog.showOpenDialog = original` 恢复原函数对象，后续 `app.evaluate` 在同一主进程 isolate、同一 `dialog` 模块对象上读 `original.__shakeinkWasTemporary` 为 `undefined`，`Boolean(...) === false` 成立（能恢复、能读到 false）。

**修改建议（用以下精确规格整体替换 `:171-175` 的替换与恢复检查段）**
1. 抽出并导出纯函数 `countSharpCacheEntries(cacheKeys)`：`cacheKeys.filter(k => typeof k === 'string' && k.replaceAll('\\', '/').includes('/node_modules/sharp/')).length`（JS 源码里 `'\\'` 即两个字符：单引号-反斜杠-反斜杠-单引号；Markdown 行内代码写 `` k.replaceAll('\\', '/') ``）。单测传入 Windows 形态键 `['C:\\app\\node_modules\\sharp\\lib\\index.js', 'C:\\app\\node_modules\\other\\x.js']` 断言结果为 `1`。
2. 替换与恢复断言代码统一为：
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
   随后 `page.evaluate` 调 `window.desktop.chooseAvatar(crypto.randomUUID(), null)`（不调第二次），再在主进程执行 `app.evaluate(({ dialog }) => dialog.showOpenDialog.__shakeinkWasTemporary !== true)`，断言返回 `true`，把该返回值赋给 `restored` 变量写入 `report.sharpLazy.restored`（不写死字面量 `true`）。

### RB5. 本地 Win11 `v.cmd` 在 `probe.ps1` 写哈希清单与 `_DONE` 之后写 `probe-exit.txt` 进 `out/`；`--evidence` 路径两处矛盾；远端 `evidence-sha256.json` 本地集合核对公式漏排除清单自身

**证据（确定性失败）**
1. `v.cmd`（`02-plan.md:552-553`）：
   `powershell.exe ...` 结束后执行 `echo %ERRORLEVEL%>"%ROOT%out\probe-exit.txt"`。而 `probe.ps1`（`:566-567`）在结束前已生成 `out/out-SHA256.json` 并最后写 `$out/_DONE`。
   结果 FAT 上 `out/` 多出未列入清单的 `probe-exit.txt`，且 `_DONE` 不是最后写入的文件 → 直接撞上 `:593` 的严格断言「断言 `out/` 下除 `out-SHA256.json`/`_DONE` 外没有未列入清单的多余文件（`readdir` 集合精确相等）」→ **每次本地 Win11 读回必判 `failed/incomplete-readback`**；同时 `:593` 又要求读回 `probe-exit.txt`，两者不可能同时满足。
2. `--evidence` 自相矛盾：`:563` 写 `'--evidence', (Join-Path $out 'guest')`、`:565` 写「guest 输出写 `out/guest/`」、`:591` 还写 `mcopy ::/out/guest`；而 `:592` 括号内又写「修正设计：`--evidence` 传 `$out`」。若按 `:563` 建子目录 `out/guest`，相对路径含 `/` 会违反 `:593`「`relativePath` 不含 `/`」断言，`mcopy ::/out/*`（不带 `-s`）也不会把子目录内容扁平读回。
3. 远端证据清单自排除口径不一致：`:479` 规定 `evidence-sha256.json` 列出**除自身外**所有文件；而 `:641` 本地核对写「读回文件集合与清单精确相等」——读回集合还包含 `evidence-sha256.json` 本身，直接相等比较必不等（本地 Win11 的 `:593` 已明确写了排除 `out-SHA256.json`/`_DONE` 是对的，远端 `:641` 漏了同样写法）。

**修改建议（可直接替换文字）**
1. `v.cmd`（纯 ASCII、CRLF）整体替换为（`powershell` 之后**不再有任何写 FAT 文件的操作**）：
   ```bat
   @echo off
   setlocal
   set "ROOT=%~dp0"
   mkdir "%ROOT%out" 2>nul
   echo started>"%ROOT%out\started.txt"
   powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%ROOT%probe.ps1"
   shutdown /s /t 5
   ```
2. `probe.ps1` 收尾顺序固定为（在 `try/catch/finally` 的 `finally` 中执行）：
   - 写 `probe-exit.txt` 到 `$out`（成功路径写 `'0'`，catch 路径写 `'1'`，始终先写它）；
   - 生成 `out-SHA256.json`：遍历 `$out` 下**顶层文件**（不递归子目录），排除 `out-SHA256.json` 与 `_DONE` 两个文件名，记录每个文件 `{size, sha256}`；
   - **最后**写 `$out\_DONE`（内容 `DONE`）；随后 `exit $exitCode`。
3. 删除 `:563`、`:565`、`:591` 中所有 `'guest'` 子目录写法与 `mcopy ::/out/guest` 文字：统一 `--evidence` 直接传 `$out`（guest 脚本把 `guest-accept.json`、`os-info.json`、`vm-first.png`、`vm-reopen.png` 直接写到 `$out` 根下）；宿主读回只需 `mcopy -o -i "$FAT" ::/out/* <readbackDir>/`（`out/` 内全是普通文件，无子目录；`readbackDir` 预建为空目录），核对集合公式写死为：
   `new Set(readdirSync(readbackDir))` 减去 `{'out-SHA256.json', '_DONE'}` 后，与 `Object.keys(outSHA256)` **集合精确相等**；每个文件 size 与 sha256 相等；`_DONE` 内容与 `out-SHA256.json` 可解析性通过。`guest-accept.json.passed` 单独作为验收结论判定（读回完整性与验收通过分开报告）。
4. `:641` 远端 `evidence-sha256.json` 核对改为：「远端证据分支解出文件集合 **减去 `evidence-sha256.json` 自身** 后，与清单键集合精确相等；每个文件 `size` 与 `sha256` 相等」。

### RB6. workflow 文件命名/数量 4 与 5 两套矛盾；git 断言与 bare 仓库命令有误

**证据**
- §5.3 `:354,361` 写「删除旧 `release-020.yml` 和 `release-020-target.yml`，新增 `release-020-build.yml`、`release-020-verify.yml`、`release-020-retry.yml`」；而 `:610` 先列出含 `release-020-build.yml` 的 **5 路径** diff 集合断言，后半段又改成「`release-020.yml` 覆盖、删 `release-020-target.yml`、新增 `verify`/`retry`、断言精确等于这 **4** 个路径」。§6 `:606` 又写「写三份新 workflow 到 `release-020-build.yml`...」。若同时创建 `release-020.yml`（build）和 `release-020-build.yml` 且两者都有 `[sr020b-` 触发条件，Phase A 会跑两份重复构建；若只建其一，预推 diff 断言必失败。
- `:616` 断言 `git diff --quiet S Cv -- . ':!.github/workflows'` 为空：`Cv` 相对 `S` 除了 workflow 差异外还新增了 `.vm-input/` 和 `.release-input/`，所以该 `git diff --quiet` **必返回退出码 1**。
- `:605` 写「`git rm --cached ...`（或...`update-index --force-remove`）」：在 `W/branch.git` 这种 **bare** 仓库上跑 `git rm --cached` 会因无工作树报 `fatal: this operation must be run in a work tree`。
- `:601` `git fetch origin build/0.2.0-vm` 未指明执行目录/仓库：`W/branch.git` 是 `git init --bare` 新建仓库，没有 `origin` remote，若带 `GIT_DIR=W/branch.git` 跑必报无 `origin`；若在主仓跑则对象进主仓 `.git/objects`（靠 alternates 读）需写明。
- `:606` `hash-object -w` 后自问自答 `配好 GIT_OBJECT_DIRECTORY？` 是多余干扰（`GIT_DIR=W/branch.git` 下直接写入该 gitdir 的 `objects`，`alternates` 只用于读，不设 `GIT_OBJECT_DIRECTORY` 即可）。

**修改建议（统一为唯一 4 文件方案，替换 §5.3 `:354-364` 与 §6 `:602-611`、`:616` 对应段落）**
1. 三份 workflow 文件唯一约定：
   - `.github/workflows/release-020.yml`：**修改覆盖**为 Phase A build workflow（消息标记 `[sr020b-<batch>]`）；
   - `.github/workflows/release-020-target.yml`：**删除**（`git update-index --force-remove .github/workflows/release-020-target.yml`）；
   - `.github/workflows/release-020-verify.yml`：**新增**（`[sr020v-`）；
   - `.github/workflows/release-020-retry.yml`：**新增**（`[sr020r-`）。
   **绝不创建 `.github/workflows/release-020-build.yml`**。`git diff --name-only S Cb` 排序后精确等于以下 4 个字符串数组（§5.3 与 §6 写同一个数组）：
   `[".github/workflows/release-020-verify.yml", ".github/workflows/release-020-retry.yml", ".github/workflows/release-020-target.yml", ".github/workflows/release-020.yml"]`（排序写法按脚本 `.sort()` 结果比较集合即可）。
2. `W/branch.git` 全部索引操作用 `GIT_INDEX_FILE=<mktemp 临时文件>` + `git --git-dir=W/branch.git update-index --force-remove ...` 与 `update-index --add --cacheinfo 100644,<blobSha>,<path>`，**只用** `update-index`，不用 `git add`/`git rm`；blob 用 `git --git-dir=W/branch.git hash-object -w <file>` 写入（不设 `GIT_OBJECT_DIRECTORY`）。
3. `R0` 对象获取与 alternates 明确写法：
   - `objects/info/alternates` 内写**绝对路径** `$HOME/Projects/shakeink-desktop/.git/objects`（写绝对路径避免相对 alternates 按 `objects/` 目录解析出错），不在 `W/branch.git` 上跑 `gc`/`prune`/`repack`。
   - 执行 `git -C $HOME/Projects/shakeink-desktop fetch --no-tags origin build/0.2.0-vm`（显式在主仓 fetch，更新 `origin/build/0.2.0-vm` 远程跟踪引用，不动工作区与本地分支），再核对 `git -C <主仓> rev-parse origin/build/0.2.0-vm` == `git ls-remote git@github.com:mySingleLive/shakeink-desktop.git refs/heads/build/0.2.0-vm` 第一列 == `R0`。
   - 推前断言 `git --git-dir=W/branch.git rev-list --objects <Cb> >/dev/null` 与 `... <Cv>` 退出码 0（证明推送提交全对象闭包在本地含 alternates 的对象库中可读），且所有 `commit-tree -p` 用显式 40 位 SHA。
4. `:616` 的跨树一致性断言改为 Node 集合断言（不用易漏 pathspec 的 `--quiet`）：
   `git diff --name-only -z S Cv` 按 NUL 分割后，每个路径必须满足：属于上述 4 个 workflow 路径之一（或按实际 workflow 白名单），**或**以 `.vm-input/mac-arm64/`、`.vm-input/mac-x64/` 为前缀，**或**等于 `.release-input/verify-input.json`；同时单独断言 `git diff --name-only S Cb` 精确等于那 4 个 workflow 路径、`git diff --name-only Cb Cv` 精确等于 `.vm-input` 分片/`SHA256SUMS.txt` 与 `.release-input/verify-input.json` 集合。

### RB7. `verify` job sparse 清单漏 `/.release-input/verify-input.json` 与 `/package-lock.json`；`retry` sparse 未明确

**证据**
- `02-plan.md:457` `verify` 第 1 步 sparse 写的是 `/package.json`、`/scripts/release-vm-artifact.mjs`、`/scripts/release-guest-accept.mjs`（Mac 加 `/.vm-input/mac-<arch>/*`）——**不含 `/.release-input/verify-input.json`**！而 `:465`（Mac 读 EXPECTED_SHA256）、`:470`（Win `read-input`）、`:471`（Win env）、`:473`（Linux）、`:477`（`run` 参数）全都要读 `.release-input/verify-input.json`，sparse 未包含则文件不在工作区，`read-input` 必报 ENOENT。
- `/package-lock.json` 只在 `:460` 散文括号里提醒「必须加进 sparse」，未落进 `:457` 的清单；`release-vm-artifact.mjs:19` 还要读 `../package.json`（已在清单）。
- `retry`（`:624`）只笼统写「checkout `.vm-input` 与脚本」，未明确包含 `/.release-input/retry-input.json`、`/package.json`、`/package-lock.json`、`/scripts/release-vm-artifact.mjs`、`/scripts/release-guest-accept.mjs`。

**修改建议（替换 `:457` 第 1 步并补进 `retry` 说明，写成最终唯一 YAML 文本）**
首轮 `verify` job checkout 固定：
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
Mac 两个 verify job 在末尾追加一行 `/.vm-input/mac-<arch>/*`（对应 arch）。基线 checkout 保留独立第二步 `path: baseline-src`。`retry` 的各 target job checkout 把上面 `/.release-input/verify-input.json` 换成 `/.release-input/retry-input.json`（`ref: ${{ github.sha }}` 即 `Cr`，无需 checkout `Cv` 目录），Mac 同样加 `/.vm-input/mac-<arch>/*`；删掉 `:457`、`:460` 中补丁式提醒文字，合并为这一份清单。

### RB8. `gate` 允许「无 `if`」导致推 `Cb` 也触发 `gate` 失败；`gate` 推证据分支缺 `contents: write` 必 403；`gate` 分支名两处不一致；`retry` `needs` 链未闭合

**证据**
1. `02-plan.md:443` 写 `gate`「无 `if` 或继承 workflow job if `[sr020v-`」。三个 workflow 都是 `on: push: branches: ['build/0.2.0-vm']`：推 `Cb`（消息含 `[sr020b-`）时，GitHub 会为 `Cb` 上存在的 `release-020-verify.yml` 也创建一个 Actions run；若 `gate` 无 `if`，`gate` 会在这个 `Cb` run 中启动，`Cb` 树里没有 `.release-input/verify-input.json`，`gate` 必失败并在 `Cb` 上留下一个失败的检查记录。`retry` 中的 `retry-select`/`gate` 同理。
2. `:365` 只给 `preflight`、`package-win`、`package-linux` 与 `verify` 配 `contents: write`；而 `gate` 在 `:449` 和 `:636` 都要用 `GITHUB_TOKEN` 推 orphan 证据分支。`gate` 只有默认 `{contents: read, actions: read}` 时，`git push` 会被 GitHub 拒绝（403），`gate` 失败，四个 `verify`（`needs: gate`）全部跳过。
3. `gate` 证据分支名 `:449` 写 `release-020-evidence-<batch>-gate`，`:636` 写 `release-020-evidence-<batch>-r1-gate`；且 `gate` 证据目录只提 `producer-gate.json`，未包含 `evidence-sha256.json`，而 `:641` 对所有证据分支统一校验清单。
4. `retry` 的 `runs-on: ${{ needs.retry-select.outputs... }}`（`:634`）在 GitHub 上**合法**（见第 3 节专项确认引官方文档），但前提是 job 的 `needs` 里必须显式包含 `retry-select`（否则 `needs.retry-select` 上下文为空，job 配置求值失败）；retry 目标 job 若还要等 `gate`，`needs` 必须同时含两者。
5. `retry` 各 target 的 `runs-on` 白名单键名与 job 输出属性名要固定为合法标识符（下划线而非连字符，避免 `needs.retry-select.outputs.<target>_runs_on` 中 `<target>` 含连字符 `mac-arm64` 时属性访问语法不合法——连字符属性名不能用点号语法 `outputs.mac-arm64_runs_on` 解析！）。**注意 `:634` 字面写 `outputs.<target>_runs_on` 若 `<target>` 代入 `mac-arm64` 会变成 `outputs.mac-arm64_runs_on` 被解析成减法表达式，直接报错或得空值！** 必须固定四个显式输出键：`mac_arm64_runs_on`、`mac_x64_runs_on`、`win_x64_runs_on`、`linux_x64_runs_on`。

**修改建议（替换 `:365` 权限句、`:443` `gate` 开头、`:449`/`:636` 分支名、`:624` 与 `:634` retry 结构段）**
1. 三个 workflow 中**每一个 job（含 `gate`、`select` 类前置 job）都必须写本 workflow 专属消息标记 `if`**：
   - 无 `needs` 的前置 job（如首轮 `gate`）：`if: ${{ contains(github.event.head_commit.message, '[sr020v-<batch>]') }}`；`package`/`preflight` 用 `[sr020b-<batch>]`；retry 用 `[sr020r-<batch>]`。
   - 有 `needs` 的后续 job：`if: ${{ success() && contains(github.event.head_commit.message, '[sr020...-<batch>]') }}`（保留 `success()`，前置失败即跳过）。明令禁止任何 job 省略 `if`。
2. 需要推证据 orphan 分支的 job（`gate`、四个 `verify`、以及 `retry` 的 `gate` 与四个 `retry` target）统一在 job 级声明 `permissions: { contents: write, actions: read }`；纯构建推 `out` 的 `package-win`/`package-linux` 与 `preflight` 同权限；其余 job 保持 `{contents: read, actions: read}`。把 `gate` 加入 `:365` 的 `contents: write` 列表。`gate` 末尾推证据步骤 `id: pushev`（不加 `continue-on-error`），并加 `if: always()` 的最终结论步骤（若需保留失败结论）或保持普通顺序步骤：任何推证据失败使 `gate` 失败，从而阻止 `verify` 启动。为清晰起见，`gate` 把要推的文件放独立 `$RUNNER_TEMP/gate-evidence/`（含 `producer-gate.json`、`mac-dmg-check.json` 和排除自身的扁平 `evidence-sha256.json`），首轮分支名统一固定为 **`release-020-evidence-<batch>-r1-gate`**（删除 `:449` 的无 `-r1` 旧名）；retry 的 gate 推 `release-020-evidence-<batch>-<round>-gate`，同样带 `evidence-sha256.json`。
3. `retry` job 拓扑写死为：
   - `retry-select`：`runs-on: ubuntu-22.04`，`needs: []`（不写 needs 字段），`if` 检查 `[sr020r-`，job 权限 `{contents: read, actions: read}`；checkout 只需 `/.release-input/retry-input.json`（非 cone sparse），校验 `round` 匹配 `/^r[2-9][0-9]*$/`、`targets` 为 4 目标非空子集、每个 target 的 label 在按目标划分的白名单内（`mac-arm64` 仅 `['macos-15','macos-27']`、`mac-x64` 仅 `['macos-15-intel','macos-13']`、`win-x64` 仅 `['windows-2022','windows-2025']`、`linux-x64` 仅 `['ubuntu-22.04']`；缺省用首轮对应 label）。向 `$GITHUB_OUTPUT` 写 4 个下划线键 `mac_arm64_runs_on`、`mac_x64_runs_on`、`win_x64_runs_on`、`linux_x64_runs_on`。
   - `retry-gate`：`runs-on: ubuntu-22.04`，`needs: retry-select`，`if: ${{ success() && contains(...) }}`，权限 `contents: write, actions: read`，执行四包就绪/哈希/producer run 核验并推 `<round>-gate` 证据分支。
   - 四个 target job：`needs: [retry-select, retry-gate]`，`if: ${{ success() && contains(github.event.head_commit.message, '[sr020r-<batch>]') }}`，`runs-on` 分别写 `${{ needs.retry-select.outputs.mac_arm64_runs_on }}` 等对应下划线键（禁止点号后含连字符），权限 `{contents: write, actions: read}`。

### RB9. §3.3/§3.4 纯函数与测量辅助规格内部 5 处小矛盾（实现/单测会直接卡壳）

1. **`median` 排序比较器与 `tukeyHinges` 偶数半段冲突**（`:86-88`）：
   - `:86` 写「数值升序排序」但未写比较器——JS 默认 `.sort()` 是字典序（`100` 排在 `95` 前），必须明确写 `.sort((a, b) => a - b)`。
   - `:87` `tukeyHinges` 对 n=5 的下半段是 `(5-1)/2 = 2` 个元素，**偶数长度**，而 `median()`（`:86`）规定偶数长度抛 Error。若 `tukeyHinges` 内部调 `median` 求 `q1/q3` 必抛错。
   - 修改建议（替换 `:86-88`）：
     - 内部私有 helper `mid(sorted)`：`const m = sorted.length; return m % 2 === 1 ? sorted[(m - 1) / 2] : (sorted[m / 2 - 1] + sorted[m / 2]) / 2`。
     - `median(values)`：校验非空奇数长度后返回 `mid([...values].sort((a, b) => a - b))`（供 `evaluateMemoryGate` 样本中位数，保持奇数约束）。
     - `tukeyHinges(values)`：要求奇数 `n >= 3`；`s = [...values].sort((a, b) => a - b)`；`m = (n - 1) / 2`；`q1 = mid(s.slice(0, m))`、`median = mid(s)`（奇数下等于 `s[m]`）、`q3 = mid(s.slice(m + 1))`、`iqr = q3 - q1`。单测固定样例 `tukeyHinges([10, 20, 30, 40, 50])` 期望 `{q1: 15, median: 30, q3: 45, iqr: 30}`。
2. **`measureRun` Playwright launch timeout 公式与括号说明不一致**（`:151`）：写 `timeout: Math.min(readyTimeoutMs, 120000)`，同句括号却写「上限 180s 适配 TCG」。统一改为 `timeout: readyTimeoutMs`（默认 90000，本地 TCG 传 180000 即 180s），删除矛盾括号。
3. **`measureRun` 退出监听竞态与 `app.close()` 顺序**（`:161`）：先 `app.evaluate` 触发 `app.quit()` 再等待 exit、退出后再 `app.close()`，若未在 launch 后立即注册 `once(child, 'exit')`，主进程在注册前退出会漏事件而干等 45s 假超时；进程退出后再调 `app.close()` 也可能因连接已关闭 reject。改为照 `verify-image-paths-packaged.mjs:111-120` 的已验证写法：launch 后立即 `const exitPromise = once(child, 'exit')`，退出阶段 `await app.evaluate(({app}) => { setTimeout(() => app.quit(), 50) }).catch(() => {})` 后 `Promise.race([exitPromise, timeout(45000)])` 断言 `{code:0, signal:null}`，最后 `await app.close().catch(() => {})`（不再触发第二次强杀；`finally` 只在仍未退出时清理并标该样本失败）。
4. **`measureRun` 对基线臂调用 `checkRuntimeIdentity` 的路径参数**（`:154`）：必须显式写「调用 `checkRuntimeIdentity(identity, spec, await realpath(executablePath))`，其中 `executablePath` 是 `measureRun` 当前这次启动传入的可执行路径参数（新包臂为新 AppImage/新 exe，基线臂为基线 AppImage/基线 exe）」，禁止闭包误传外层新包 `launchPath`（否则基线 Linux `identity.image` 或 mac/win `identity.executable` 与外层新包路径不等必败）。Linux 的 `executableSha256 === installerSha256` 仅对新包安装包检查，基线臂走 `:148` 的 `baselineSha256 !== installerSha256` 检查（已正确，写明即可）。
5. **合成 PDF `LICENSE` 哈希散文分支去掉未核实字段猜测**（`:219`）：写「`pdfProfile` 中若有 `licenseHash` 字段则优先…实现时先读顶层键名确认」属于未决条件句。直接固定与已验证通过的 `novel-import-pdf-package-probe.cjs:25` 完全一致的规则：`out/fonts/noto-sans-sc/LICENSE` SHA-256 必须等于 `'6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2'`，`README.md` 字节长度 > 100，字体 gz 与 gunzip 后分别等于 `pdfProfile.fontGzipHash`/`fontHash`（`probe.cjs:23-26` 同口径），不写条件分支。另 `:230` `ink > 500` 与「也断言 `ink > 1000`…先本地实测确认后冻结数值」两值并存，在阶段 1 TDD 用真实 Helvetica 合成 PDF 实测后选定一个固定数值写进计划与 `03-tests.md`（建议直接用与 probe 一致的 `ink > 1000`，若本地 RED/GREEN 实测不足则实测前定为 `ink > 500` 并在计划中只保留一个数，不得验收后改）。

---

## 3. 非阻断改进建议（N1–N8）与专项问题的明确答复

### 专项问题明确答复（已核实无问题或有官方依据的点）

1. **`runs-on` 引用 `needs` 是否合法：合法。** 刚抓取的 GitHub 官方 [Contexts 文档](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts) 上下文可用表中，`jobs.<job_id>.runs-on` 允许上下文为 **`github, needs, strategy, matrix, vars, inputs`**（明确含 `needs`）；`jobs.<job_id>.if` 允许上下文为 **`github, needs, vars, inputs`** 加状态函数（所以 `github.event.head_commit.message`、`contains(...)`、`success()` 均合法）。使用条件就是 RB8 要求的：job 的 `needs` 显式包含该上游 job，且输出键名是合法点号属性名（下划线键）。
2. **`alternates` 与 `git push` 是否漏发对象：不漏发（`pack-objects` 不把 alternates 当远端已有对象）。**
   - 原理：Git 的对象库（ODB）= 本 gitdir 的 `objects/` + `objects/info/alternates` 列出的所有备用对象库，`pack-objects` 遍历本地 ODB 收集从待推 ref 可达的对象。从 pack 中排除对象只看 **remote 在 fetch/push 协商中通告的 `haves`（远端已有引用可达的对象）** 以及 bitmap 的 uninteresting 集合；位于 alternates 中、而远端没有的对象属于「本地有、远端无」，**会正常打进 pack 发给远端**。thin pack 省略的只是 delta 基对象且以远端 `haves` 为前提，服务端 `index-pack --fix-thin` 用远端对象补齐；`receive-pack` 在更新 ref 前会原子校验对象闭包完整性，若真缺对象会直接拒推而不留半截分支。
   - 真正要注意的三点（已写入 RB6）：alternates 文件里写**绝对路径**；`W/branch.git` 不做 `gc`/`prune`/`repack`（也不移动主仓 `.git`）；`hash-object -w` 直接写本 gitdir（不设 `GIT_OBJECT_DIRECTORY`）；`git fetch` 用显式 `git -C 主仓 fetch` 或显式 URL（不依赖未配置的 `origin` 名称）。稳妥替代做法（更独立，可选）：先在 `W/branch.git` 用 `git --git-dir=W/branch.git fetch --no-tags git@github.com:mySingleLive/shakeink-desktop.git refs/heads/build/0.2.0-vm` 把 `R0` 对象实体拉进 `W/branch.git`，主仓侧只额外取 `S` 树 blob（用 `git -C 主仓 cat-file` 管道或保留只读 alternates）——保留 alternates 方案本身已正确，做好 RB6 的 4 点防护即可。
3. **CI 是否还有 checkout `ref: S`：没有。** 已 grep v2 全部 `checkout`/`ref:`：Phase A 默认 checkout `github.sha`（`Cb`），`gate`/`verify` 显式 `ref: ${{ github.sha }}`（`Cv`），`retry` 按 RB7 用 `Cr`，基线用 `ref: 5f029f97030e122249405720dbdde6d1b57bd826` 到 `path: baseline-src`（`5f029f9` 在 `build/0.2.0-vm` 历史链上、推送 `Cb`/`Cv` 单父线性前进后仍在该分支可达历史中）。服务端无需 `S` commit 对象，`Cv` tree 含 `S` 全部产品文件且由 diff 白名单证明。
4. **本地 Linux overlay + 不挂 `seed.iso` 对 SSH/cloud-init/网络的影响**：
   - `seed/meta-data:1` 固定 `instance-id: shakeink-020-linux-01`；`seed/user-data` 只有 `runcmd`（挂载 `cidata` 卷标到 `/mnt/seed` 执行一次 `install.sh`），属 `once-per-instance`，cloud-init 已在首次启动完成后写入 `/var/lib/cloud` 实例状态，`instance-id` 不变不会重跑 `install.sh`；SSH 公钥在 `/home/ubuntu/.ssh/authorized_keys`（根盘内），netplan 网络配置在 `/etc/netplan/`（根盘内），与 seed ISO 是否挂载无关。所以不挂 `seed.iso` **不影响 SSH 与网络，也不会重跑 `install.sh`**。
   - 非阻断建议（N3）：保留原 `run.sh` 的 `-cdrom <绝对路径 seed.iso>` 其实更贴近已验证的原硬件拓扑，避免不挂时 `ds-identify` 多扫一遍其他 datasource 引入的额外开机延迟；无论挂或不挂，SSH 5 分钟轮询与 `cloud-init status` 检查保留即可。socket 路径 `/tmp/shakeink-slim-release-20261225/local-linux/qmp.sock`（约 56 字节）与 Win11 的 `qmp.sock`/`tpm.sock`（约 55–65 字节）均远小于 macOS 104 字节 `sun_path` 上限。
5. **两阶段时间顺序（Phase A、§5.2/阶段 3.5、`ready.json`、`Cv`）是否自洽：自洽，无提前启动 VM 的路径冲突。** §5.1 规定 arm64 完成构建/复验/用例门禁后再做 x64（`:301`）；§5.4 前置要求两台 Mac DMG 本地验证完成且 Win/Linux 包拉取核对无误才写 `ready.json`（`:426`）；`ready.json` 要求 Phase A producer run 及 `package-win`/`package-linux` 全部 `success`（`:433`）；`:434` 与 `:617` 强制 `readyAt + 10s` 后才推 `Cv`；Phase B `gate` 再用认证 API 复核 producer run `success` 与两张 Mac DMG 哈希，`verify` 全部 `needs: gate` 且 `gate.completed_at` 早于各 `verify.started_at`（服务端 UTC 时间戳）。Phase A 全程只构建不启动应用，符合「四包打包成功后才开始 VM 验收」。唯一要清理的是 §5.2 文字内部的步骤顺序重复（见 N7），把 §5.2 排成单线步骤即可。
6. **`test:package` 各测试文件在 `W/mac-arm64` + 三 env 下的真实路径依赖（已全部读源文件核实）与分母规则：**

| 文件 | 用例数与真实依赖核实 | 结论 |
|---|---|---|
| `tests/unit/packaging-config.test.ts` | 现有 5 个用例 + 追加 SLIM-U14 = 6 个；只测 `validateConfiguration` schema、`entitlements` 文本、matcher 过滤函数（`release/mac-arm64/...` 仅作为传给 filter 的字符串参数，不读该文件，见 `:55`）与 `inspectLocalRuntime`（读克隆的 `node_modules`，`:67-77`） | **不依赖** `release/mac-arm64` 签名 app；在 `W/mac-arm64` 全过。且因只依赖克隆 `node_modules` 与源码，阶段 2 在准备好的 `W/reg-new` 也可跑（§4.3 `:286` 的自问自答可删掉，明确两阶段都能跑） |
| `tests/packaging/macos-trust.test.ts` | **整个文件只有 2 个用例**（`:14` 与 `:30`），两者都硬编码 `join(project, 'release/mac-arm64/玄印写作.app')`（`:16-18` 校验固定 sha）与 `join(project, 'release/ShakeInk-0.1.0-alpha-mac-arm64.dmg')`（`:32-34` 校验固定 sha），**不受 `SHAKEINK_TEST_PACKAGE_APP` 控制**，darwin 上 `skip` 为 false | 在 `W/mac-arm64` 下恰好这 **2 个**因 ENOENT 失败，其余不会有第 3 个失败；计划白名单写实这两个完整用例名并核对失败 `code === 'ENOENT'` 完全现实、准确 |
| `tests/packaging/package-archive.test.ts` | 2 个用例，全部走 `SHAKEINK_TEST_PACKAGE_APP`/`SHAKEINK_TEST_PACKAGE_ZIP`（`:18-19`） | 用 `ditto` 同 flags ZIP + env 指向同一 `.app` → 通过 |
| `tests/packaging/packaged-resources.test.ts` | 4 个用例，全部走 env `app`（`:11`）；第 3 个 ICNS/ICO 用例读 `project/build/icon.icns`、`build/icon.ico`、`runtime-licenses/provenance.json` 及 `item.source`（`:50-77`），均在 `W/mac-arm64` 打包时由 `preparePackageResources` 生成、`public/`/`node_modules` 克隆齐全 | 在 `W/mac-arm64` 从构建输入运行 → 全过；fresh `verifyRuntimeDependencies` 在文件内已测（`:21-24`），无需 `:345` 再单独重跑一次计入统计 |
| `tests/packaging/packaged-worker.test.ts` | 1 个用例（OPT-P05），用 env `app` + `process.execPath` 跑 `resolve('tests/fixtures/packaged-worker-phase.ts')`（`:11,17`），临时数据根在 `$TMPDIR` | 在 `W/mac-arm64` 作 `cwd`、arm64 Node 24 运行 → 通过 |
| `tests/packaging/packaging-113-review.test.ts` | 3 个用例，复制 `project` 的 `out`/`prisma`/`runtime-licenses` 到 `$TMPDIR`（`:23-24`），PK113-R03 在进程内调 `WinPackager.prototype.signApp` 模拟 host（`:65`）跨平台可跑 | `W/mac-arm64` 已完整构建 → 3 个全过 |
| `tests/packaging/novel-import-pdf-package.test.ts` | 1 个用例，未设 `SHAKEINK_PDF_PACKAGE_ROOT` 在 `:28` 必断言失败；设置官方 harness 的 `appRoot` 后验 `dirname(appRoot)/package-origin.json`（harness 已写）并跑 178 页探针 | 必须先跑 `verify-novel-import-pdf-package.mjs` 拿到 `appRoot` 并设 env，再单次跑 `npm run test:package`（v2 `:348` 后半段顺序正确，前半段 `:340-347` 的旧顺序文字删掉即可） |
| `macos-release.test.ts` / `macos-adhoc.test.ts` | grep 无硬编码 `release/` 文件读取，均用 `mkdtemp` 与受控 `run` mock，少数 native 用例 `skip: process.platform !== 'darwin'` 在 macOS 上 `skip=false` 且已在上一轮 `test:package` 通过 | 在 macOS `W/mac-arm64` 下全过，平台 skip 预期为 0 |

   汇总后的精确门禁断言建议写进 §5.2/门禁 E：在 `W/mac-arm64` 单次 `npm run test:package` 后解析 TAP，断言 `fail === 2` 且失败用例全名精确等于上述 2 个 `MACREL-11 ...` 字符串、2 项 TAP 错误 `code === 'ENOENT'`，`cancelled === 0`，其余文件/用例 0 失败，把 TAP 原始 `# tests` 分母、`pass`/`fail`/`skipped`/`cancelled` 原数写入报告（实测 `skipped` 预期为 0，若出现非 0 须逐项核对是平台条件 skip 并在报告列出，不能混入 `fail` 白名单）。

### 非阻断改进建议

- **N1（内存预算 960/1120 MiB 的理由一句话）**：v1 的 900/1050 MiB 在 v2 改成了 960/1120 MiB（`983040`/`1146880`，`:79,194,684` 三处已一致，且都在测量前冻结，非测后放宽）。建议补一句调整理由（例如「为 Windows/Linux 字体与桌面/系统差异相对 macOS ~727 MiB 基线预留约 +32% 中位裕量，同时仍低于宿主机受压 ~1.18 GiB 工作集」），或若更强调用户「内存足够小」可测量前恢复 900/1050 并同步改 3 处常量——二选一写定即可，不要留无痕改动。另在 `measureRun` 新包 `bootstrap` 抽查中补 `novels === 0` 与 `assert.equal(page.url(), 'shakeink://app/')`（对齐 `release-vm-smoke.mjs:167,192`）。
- **N2（B10 两点补充落地与测试树路径去重）**：
  - `typecheck`/`typecheck:foundation` 在 `W/reg-base` 也完整执行一次（并保存 TAP/文本日志），差集键用 `(相对文件路径, TS 诊断 code, message 模板)`（行号单独记录不参与集合键，避免修改导致行号漂移误判）；若差集落在 D 类修改的测试文件，再在 `W/reg-base-tests` 跑 `typecheck` 归因，区分「D 类既有测试改动引入」与「本批/703 引入」。
  - `W/test-base-tests`（`W/reg-base-tests`）构造写明：`git archive HEAD` 解到**全新不存在目录** + 只复制 D 类那 13 个修改测试文件与 `tests/helpers/desktop-browser-css.ts`（确认该 helper 与 703 产品改动无关——它属 D 类纯测试 CSS helper）+ 克隆 `node_modules` 后执行与其他测试树相同的 `generate`/`generate:test`/`build:ui`/`build:desktop`/`preparePackageResources` 准备，再跑指定失败文件。
  - 阶段 2 全新回归树直接用新名字 `W/reg-new`、`W/reg-base`（阶段 1 TDD 树保留名 `W/test-new`，不要像 `:267` 那样 `W/test-new-fresh` 与 `W/test-new` 混写或往非空旧目录 `tar -x` 造成残留文件）。`acceptance.json` 增加顶层 `packageAcceptancePassed` 与 `fullRegressionGreen` 两个布尔字段。
- **N3（本地 Linux 启动介质与目录小项）**：
  - 建议直接沿用 `-cdrom $HOME/Projects/shakeink-desktop/.tools/accept-local-020/linux/seed.iso`（只读、与原 `run.sh` 拓扑一致；`instance-id` 不变不会重跑 `install.sh`），或保留不挂方案但把 `:499` 中自相矛盾的「挂 `-drive ...` 或不挂」删成唯一选择；SSH 就绪后执行 `cloud-init status --wait`（或检查 `/run/cloud-init/status.json` 非 error）并记录，再跑 apt。
  - `driver-linux.tar.gz` 明确打包命令：`tar -C <stageDir> -czf driver-linux.tar.gz node_modules release-guest-accept.mjs`（其中 `stageDir/node_modules/` 只含 `playwright` 和 `playwright-core` 两个目录）；来宾解包先 `mkdir -p .../driver && tar -xzf ... -C .../driver`，运行 guest 脚本前先 `cd /home/ubuntu/shakeink-rel-<batch>`（`02-plan.md:517` 用了相对 `./node` 与 `driver/...`，必须保证 cwd 在该目录）。处置表 M4 说用 `npm pack` tgz 离线安装而正文 `:511` 改成了直接拷纯 JS 目录 tar.gz——正文方案已实测可行且更省事，把处置表与正文统一为「宿主直接抽 `playwright`+`playwright-core` 目录打 tar.gz」即可。
- **N4（`inspectAppImageSquashfsHeader` 查找步长改为逐字节 `indexOf`，消除漏检风险）**：`:102` 写「以 4096 步长查找 `hsqs`」——AppImage FUSE2 runtime ELF 的字节长度不保证是 4096 的整数倍，`mksquashfs -offset <runtime长度>` 的 squashfs 超级块可能落在非 4096 对齐偏移上，4096 步长会漏掉它并误报「找不到 `hsqs`」，导致 `package-linux` 静态门禁假失败。改为：`const needle = Buffer.from('hsqs', 'latin1'); let pos = buffer.indexOf(needle, 0);` 循环 `while (pos !== -1 && pos + 64 <= buffer.length)`，对每个候选读 `compression`（`+20` uint16LE）、`block_size`（`+12` uint32LE）、`s_major`（`+28` uint16LE），仅当 `s_major === 4 && compression >= 1 && compression <= 7 && block_size >= 4096 && block_size <= 1048576 && (block_size & (block_size - 1)) === 0` 时认定找到超级块并返回，否则 `pos = buffer.indexOf(needle, pos + 1)` 继续（Node 原生 `indexOf` 在 4 MiB 内毫秒级完成）；找不到再抛错。同时统一 `:102` 与 `:413` 读取长度（都读文件前 **4 MiB**，搜索上界 `min(buffer.length - 65536, 4*1024*1024)` 与实际读入长度一致——若 `len - 65536` 计算则保留 `pos + 65536 <= buffer.length` 边界断言）。squashfs 超级块字段偏移核实正确：`block_size` 在 `+12`、`compression` 在 `+20`、`s_major` 在 `+28`，`s_magic` `'hsqs'` 在 `+0`。
- **N5（`retry` 非目标 job 不空跑与本地采集规则写清）**：`:624` 现在让非目标 job 也调度到对应 OS runner 上跑再 `exit 0`（浪费时间且本地可能误看 run 绿）。改为：target job 第 1 步（ubuntu 上也可统一用一个轻量 `ubuntu-22.04` 前置 `retry-select` 直接算好 4 个 `run_<key>` 布尔输出到 `retry-select` outputs，target job 的**每个重步骤**加 `if: steps...` 不方便改 job 级——更简单是保留 job 内首步输出 `want` 到 `$GITHUB_OUTPUT`（`id: want`），后续 `checkout`/`setup-node`/`download-artifact`/`pre`/`run` 步骤统一加 `if: steps.want.outputs.run == 'true'`——注意默认隐式 `success()` 与自定义 `if` 组合写 `${{ success() && steps.want.outputs.run == 'true' }}`，最终结论步骤 `if: ${{ always() }}` 中若 `want != 'true'` 直接 `exit 0`，是目标则按 §5.5 第 7 步全套条件判定）。`retry` 目标 job 的 `if` 外层仍为 `success() && contains('[sr020r-')` 保证 `retry-gate` 失败时所有 target 不跑。本地 §7 补一句：对 `Cr` 的 run 只采集 `retry-input.json.targets` 列出的目标证据分支与对应 job `conclusion`，非目标 job 跳过属预期、不视为失败也不计入通过；对 `targets` 中每个目标必须同时满足 `jobs API conclusion === 'success'` 和对应 `<round>` 证据分支 `guest-accept.json.passed === true` 才记补验通过。同时删掉 `:624` 首句「checkout `Cv` 中的脚本？更清晰…」自问自答文字。
- **N6（本地 Win11 `Start-Process` 参数与 Gate D 文案对齐）**：`:564` 删掉 `-NoNewWindow` 字样只保留 `-WindowStyle Hidden`（PowerShell `Start-Process` 中 `-NoNewWindow` 与 `-WindowStyle` 互斥同传会抛参数错误）；`params.json` 读取写 `Get-Content -Raw -Encoding UTF8`；调 `Start-Process` 前断言 `$nodeArgs` 每个元素不含空格（当前 FAT 根目录与 `$LOCALAPPDATA` 用户名 `Review` 路径均无空格，断言可防止未来路径变动静默拼错参数）。§9 门禁 D `:685` 文案「后 sharp/libvips 已映射」改为「后 sharp 原生绑定/libvips 映射命中数 > 0（`findSharpNativeModules` 判定，Windows 上 libvips 若静态链接入 `.node` 由 `sharp-win32-x64.node` 命中代表）」，与代码判定完全一致。
- **N7（§5.1/§5.2 打包与用例段落去残留疑问句）**：
  - `:321` 删除残留笔误 `` `$HOME/Projects/shakeink-desktop/W??` ``，只保留正确绝对路径 `/tmp/shakeink-slim-release-20261225/mac-arm64/scripts/verify-macos-release.mjs`。
  - `:332` 四路径图片验证写成确定命令（去掉 `NODE_PATH` 疑问句）：在对应 `W/mac-<arch>` 子 shell 内，arm64 用 `node scripts/verify-image-paths-packaged.mjs <该树拷出的 app 可执行路径> <E/mac-arm64-image-paths>`，x64 用 `arch -x86_64 "$XN/bin/node" scripts/verify-image-paths-packaged.mjs <x64 app 可执行路径> <E/mac-x64-image-paths>`。原因：脚本 `:132` 驱动侧 `import('sharp')` 加载的是脚本所在树的 `node_modules/sharp`，x64 树里是 x64 `sharp`，用 x64 Node 驱动即可正常加载（x64 Node 下的 `execFileSync(process.execPath, ['--import','tsx',...], {cwd: projectRoot})` 也自动继承 x64 `process.execPath`）。产物路径用 `W/app-copy-<arch>/...`（只读驱动不改 `.app` 字节）或 `$TMPDIR` 副本均可。
  - §5.2（`:338-348`）按唯一顺序重排为三步，删重复旧段落：
    1. `ditto` 生成 `W/pkg-zip/ShakeInk-0.2.0-mac-arm64.zip`（源为 `W/app-copy-arm64/玄印写作.app`）；
    2. 在 `W/mac-arm64` 跑 `node scripts/verify-novel-import-pdf-package.mjs`，捕获 stdout 解析最后一行 JSON 断言 `stage === 'novel-import-pdf-isolated-package-ready'` 并取 `appRoot`（同时核对 `dirname(appRoot)/package-origin.json` 存在且 `origin.isolatedAppRoot === appRoot`）；
    3. 设齐 `SHAKEINK_TEST_PACKAGE_APP`、`SHAKEINK_TEST_PACKAGE_ZIP`、`SHAKEINK_PDF_PACKAGE_ROOT` 三个 env 在 `W/mac-arm64` 跑**一次** `npm run test:package` 保存完整 TAP；删掉 `:345` 额外重跑段与 `:346-347` 单独跑 `novel-import-pdf-package.test.ts` 的旧指令。按上面专项确认把 `macos-trust` 白名单写为两个完整测试名字符串并加 `fail === 2`/`ENOENT`/`cancelled === 0` 断言。
  - 在 `W/mac-<arch>` 打包后从唯一 staging 目录读取 `package-static-darwin-<arch>.json` 断言 `locales.kept` 精确 `deepEqual ['en.lproj', 'zh_CN.lproj']` 并把该 JSON 复制到 `verification/build-info/`（不进 `apple/`）；同时 `:388` Windows autocrlf 段落删掉疑问句，保留确定指令「checkout 前 `git config --global core.autocrlf false`，checkout `with: {persist-credentials: false, fetch-depth: 1}`，checkout 后 `git config core.autocrlf false` 并 `git diff --quiet`」。
- **N8（`S` 冻结细节与全文草稿语气清理）**：`:259` `.env` 检查写成正则路径匹配 `(^|/)\.env($|\.)`（本机已核实 `.env.example` 文件不存在，此写法不会误伤任何正常模板文件）；`:254` 把白名单外非 `docs/` 未跟踪文件检查改为**脚本硬断言**（`actualUntrackedNonDocsSet == expectedNewFilesSet` 按集合比较不等则非零退出脚本，只有人工修改计划白名单后重跑才能过，避免「停下来人工」靠记忆）；`S` 的 `commit-tree -p` 用显式 SHA `9a3ffe05c915190204f893b2a4a7206a97df4eac` 而非字面 `HEAD`；把 `:219`（已在 RB9 处理）、`:254`、`:267`、`:286`、`:321`、`:332`、`:345-348`、`:388`、`:443`「无 if 或…」、`:449`、`:563`/`:565`、`:592`、`:605-606`、`:610`、`:624`、`:634` 中残留的「？」「或者…更简洁」「也可」「先读…再定」等方案讨论语气在定稿 `v2.1` 中全部删成单一陈述句指令，确保后续 TDD 与 `03-tests.md` 只引用唯一口径。

**复审收尾建议**：本轮 9 个阻断项均为局部明确替换（其中只有 RB1 需要改动已在 `S` 白名单内的 `scripts/packaging-slimming.mjs` 与追加测试，不动产品业务代码，且对 macOS/Windows 行为零改变）。主代理完成上述替换并做全文一致性 grep（重点 grep `release-020-build.yml`、`W??`、`Join-Path $out 'guest'`、`probe-exit`、`replaceAll('\\\\'`、`ref: S`、5 路径数组、`contents: write` 列表）后，可交第 3 轮快速只读核对（聚焦 RB1–RB9 替换点与 `S` 白名单/门禁数字一致性）；通过后按 AGENTS.md 顺序编写 `03-tests.md` 并做独立用例审核。


---

## 主代理核实与修订处置（对应第 2 轮复审 RB1–RB9 与 N1–N8）

第 2 轮结论为「不通过（已非常接近通过）」。主代理逐项核对后**全部采纳 RB1–RB9 与 N1–N8**，其中 RB1 已由主代理独立复核确认（`package-lock.json` 中全部 17 个 musl 包条目 `libc` 均为 `undefined`，`@img/sharp-libvips-linuxmusl-x64` 等真实包 `package.json` 同样无 `libc` 字段——因此不修该规则，Linux musl 确实裁不掉）。所有修订已一次性落进 `02-plan.md`（v2.1 定稿，SHA-256 `05d878a2433264a9ada8ce015c44e363fb9db4e424f161c20b80712c90def945`），并清除全文草稿问号/备选方案语气。逐项映射如下：

| 审核项 | 主代理核实 | v2.1 落实位置与结果 |
|---|---|---|
| RB1 musl 包无 `libc` 字段导致 703 规则裁不掉 musl | 属实（已用 Node 读 lock 核实 17 个 musl 包全部 `libc: undefined`） | §3.1 第 2 项与 `SLIM-U05b`：在 `scripts/packaging-slimming.mjs` 新增导出纯函数 `muslPackageName(name)`（`/linuxmusl-/` 或 `/linux-.+-musl$/`），`keepsOptionalPackage` 在无有效非空 `libc` 数组时按 `muslPackageName` 判定；保留既有 `SLIM-U05` 全部断言；`SLIM-U05b` 用真实 lock 形态 metadata 与 `optionalDependencies` 夹具覆盖；`package-linux` 静态门禁补 `@img`/`@napi-rs` 目录无 `musl` 名断言、`topSkipped` 非重叠字节与 `removedPackages` 对应断言。改动文件均在原 `S` `newFiles` 白名单内，不触碰 `desktop`/`src` 9 路径断言。TDD 先 RED 后 GREEN |
| RB2 NSIS stub PE machine 可能为 32 位 | 属实（`release-vm-artifact.mjs:54-55` 原注释佐证） | §3.3.2：硬断言安装后 `--executable` PE machine == `0x8664`；`--installer` 只断言 `MZ`/`PE\0\0` 并记录 `installerPeMachine`（允许 `0x014c`） |
| RB3 Linux `sharedObjects` 正对照正则不达标 | 属实（Linux 通常只有 `libc.so.6` 命中） | §3.3.1 第 12 项：改为 `length > 20` 且 `/ntdll\.dll|kernel32\.dll|libc\.so|libsystem/i` 命中 ≥1 条，配 Linux/macOS/Windows 与反例单测 |
| RB4 `replaceAll` 反斜杠与 wrapper 标记 | 属实 | §3.3.1 第 13 项 `countSharpCacheEntries` 独立纯函数（代码块写 `'\\'`），主进程只返回 `cacheKeys` 数组由驱动侧调用同一已单测纯函数计算；§3.3.6 给出完整 `const wrapper` + `wrapper.__shakeinkWasTemporary = true` + 自恢复代码块，`restored` 取自 `app.evaluate` 返回值变量写入报告 |
| RB5 Win11 `probe-exit.txt` 晚于清单写入、`--evidence` 矛盾、远端清单自排除 | 属实 | §5.6.2 重写：`v.cmd` 在 PowerShell 后不写任何 FAT 文件；`probe.ps1` `finally` 严格按 `probe-exit.txt` → `out-SHA256.json`（顶层文件、断言无子目录、排除 `out-SHA256.json` 与 `_DONE`）→ `_DONE` 顺序写，最后 `exit $exitCode`；`--evidence` 统一传 `$out`（删除全部 `out/guest` 子目录写法），宿主读回 `mcopy ::/out/*` 后核对「实际文件集合减 `{out-SHA256.json, _DONE}` == 清单键集合」；§7.3 远端 `evidence-sha256.json` 核对改为「实际文件集合减 `evidence-sha256.json` == 清单键集合」 |
| RB6 workflow 4/5 路径矛盾、`git diff --quiet` 误用、bare `git rm`、fetch 目录 | 属实 | §5.3.0 与 §6 统一唯一 4 路径白名单 `WORKFLOW_DIFF_PATHS`（改 `release-020.yml`、删 `release-020-target.yml`、增 `release-020-verify.yml`、增 `release-020-retry.yml`；明令不创建 `release-020-build.yml`）；`B_GIT` 只用 `GIT_INDEX_FILE` + `update-index --force-remove` / `--cacheinfo`（逗号格式，并已列入执行前 smoke test）；fetch 显式 `git -C 主仓 fetch`；对象一致性改 Node/Python NUL 分隔路径谓词断言，不用 `git diff --quiet` 配排除 pathspec |
| RB7 `verify`/`retry` sparse 清单漏项 | 属实 | §5.5.3 给出最终唯一 YAML sparse 块（含 `/package.json`、`/package-lock.json`、两个脚本、`/.release-input/verify-input.json`，Mac 加对应 `/.vm-input/mac-<arch>/*`）；retry 明确替换为 `/.release-input/retry-input.json` |
| RB8 无 `if` 的 `gate` 误触发、`gate` 缺 `contents: write`、`gate` 分支名不一致、retry `needs` 与连字符属性键 | 属实 | §5.3.0 强制**每个 job** 显式写 `if` 与 `name:`；`gate` 与 retry `retry-gate` 均声明 `{contents: write, actions: read}`；首轮 gate 分支名统一 `release-020-evidence-<batch>-r1-gate` 且含排除自身的 `evidence-sha256.json`；retry 结构写死为 `retry-select` → `retry-gate` → 四个目标 job（`needs: [retry-select, retry-gate]`），8 个输出键全下划线（`mac_arm64_runs_on`、`run_mac_arm64` 等） |
| RB9 `median` 排序与偶数半段、`measureRun` timeout/退出竞态/基线参数、LICENSE 与 `ink` 二值并存 | 属实 | §3.3.1：`mid` 处理偶数半段均值，`median` 用 `.sort((a,b)=>a-b)` 限奇数非空，`tukeyHinges` 固定真值单测（`[10,20,30,40,50]` → `{q1:15,median:30,q3:45,iqr:30}`）；`measureRun` `timeout: readyTimeoutMs`、launch 后立即 `once(child,'exit')`、`app.evaluate(...).catch` + `Promise.race` + `app.close().catch`、每臂传自己的 `armReal` 给 `checkRuntimeIdentity`；LICENSE 固定常量哈希；`ink > 1000` 单值冻结（用与已通过 sentinel 相同的字号/坐标且文字更长论证达标） |
| N1 960/1120 阈值理由、`novels===0` 与 URL 断言 | 采纳 | §3.3.1 阈值参数段补测量前冻结理由；§3.3.5 新包/基线抽查断言 `novels === 0` 与 `page.url() === 'shakeink://app/'`；并明确**先采集 `getAppMetrics`/OS 内存再跑 `bootstrap` 业务抽查**，避免业务查询影响 5s 时点内存样本 |
| N2 `typecheck` 基线差集、`reg-base-tests` 构造、`reg-*` 命名与 `acceptance.json` 双布尔 | 采纳 | §4.2/§4.3：回归树统一命名 `W/reg-new`/`W/reg-base`/`W/reg-base-tests`（fresh 不存在目录），`typecheck` 两树全量执行、签名键 `(相对路径, TS code, message)` 不含行列号，必要时 `reg-base-tests` 归因；`acceptance.json` 分设 `packageAcceptancePassed` 与 `fullRegressionGreen`，明确 `fullRegressionGreen=false` 时 AGENTS 字面全绿未满足并如实披露 |
| N3 Linux 介质与 driver tar 明确 | 采纳 | §5.6.1 统一挂只读 `-cdrom <原 seed.iso>` + `cloud-init status --wait`；`driver-linux.tar.gz` 打包固定 `node_modules release-guest-accept.mjs`（含纯 JS playwright 两目录与脚本），明确 `cd` 与解包路径（runner 直接执行 `driver/release-guest-accept.mjs`） |
| N4 `hsqs` 改 `indexOf` 逐字节候选扫描与 superblock 字段校验 | 采纳 | §3.3.1 第 15 项与 Linux 静态门禁：统一读前 4 MiB，`buffer.indexOf(needle, pos+1)` 循环候选，校验 `sMajor === 4`（+28）、compression 1..7（+20）、block_size 2 的幂且在 4096..1048576（+12），单测覆盖非 4096 对齐偏移 |
| N5 retry 非目标 job 不空跑与本地采集口径 | 采纳（改用更干净的 job 级 `if` 跳过） | §6.2 retry：`retry-select` 输出 `run_<key>` 布尔字符串与 `<key>_runs_on`，目标 job 级 `if` 直接含 `needs.retry-select.outputs.run_<key> == 'true'`，非目标 job 直接 `skipped` 不占 VM；本地核对 `targets` 内目标须同时满足 job `conclusion === 'success'` 和证据 `passed === true`，非目标预期 `skipped` 不计失败也不计通过。同时补充 immutable orphan 分支前置 `ls-remote` 为空检查与「重出包一律递增 `<batch>`」规则（用子 shell 函数体修复 bash `||` 屏蔽 `set -e` 与 trap `local` 作用域陷阱——已在宿主实测验证） |
| N6 `Start-Process` 互斥参数与 Gate D 文案 | 采纳 | §5.6.2 只用 `-WindowStyle Hidden` 去掉 `-NoNewWindow`，`params.json` 用 `Get-Content -Encoding UTF8`，断言 `$nodeArgs` 无空格；§9 门禁 D 改为「sharp 原生绑定/libvips 命中数 > 0（`findSharpNativeModules` 判定）」 |
| N7 `W??`、图片驱动架构 Node、§5.2 顺序与精确测试名、autocrlf | 采纳 | §5.1/§5.2 清理 `W??`；图片驱动在 `W/mac-<arch>` 内按对应架构 Node 运行；§5.2 固定三步（ZIP → NI-PDF15 官方 harness → 设三 env 单次 `npm run test:package`），`macos-trust` 两个精确全名写死并断言 `fail === 2`、`cancelled === 0`、`ENOENT` 诊断块，无其他失败；Win checkout autocrlf 指令单线化 |
| N8 `.env` 正则、未跟踪集合硬断言、`commit-tree` 显式 SHA、草稿语气清理 | 采纳 | §4.1 与全文：`S` 未跟踪非 `docs` 集合与 `newFiles` 数组 `deepEqual` 硬断言；`commit-tree -p` 用显式 `9a3ffe05...`；`.env` 用 `(^|/)\.env($|\.)`；v2.1 经脚本扫描断言不含中文问号 `？`、西里尔混入字符与草稿备选短语 |
