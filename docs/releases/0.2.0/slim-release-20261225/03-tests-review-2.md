# 03 测试用例独立审核记录（第 2 轮审核）

审核方式：独立子代理（恢复第 1 轮用例审核上下文，`subagent_type: explore` 只读审核并实测计算）。审核对象：修订后的 `03-tests.md`（SHA-256 `6f455aab5cbe9cb90e01a8ce0bc78275db2937978eaf405e3d9e6ea5b00da7bd`）与同步后的 `02-plan.md`（SHA-256 `3b13ea97e65aeda9b663799f2635c1e9a6b5b4aebd4457e6401714a4f282884e`）。以下为子代理返回原文（原样保留），其后为主代理定点修订与最终确认。

---

已核对两份基准 SHA-256 与输入完全一致（`03-tests.md` = `6f455aab…00da7bd`，`02-plan.md` = `3b13ea97…82884e`），并已通读两份正文与 `03-tests-review.md` 处置表。全程只读，未改仓库任何文件、未跑构建/测试/Electron/QEMU，仅用 node/python3 做内存数值与正则模拟验证；审核结束时两份文件哈希复算不变，`git status --short` 仍为原 99 条。

## 1. 总体结论

**有条件通过**（完成下方 **3 处阻断项机械定点替换**并核对旧串命中次数为 1 后，即视为通过，无需再全文复审；未落盘前不进入 TDD/预推执行）。

第 1 轮 T-B1–T-B15 的绝大部分与 T-M1–T-M13 已在 `03-tests.md` 正文与同步后的 `02-plan.md` 真实落地（非只写处置表），但第 2 轮修订新引入 **3 处会导致测试/预检必失败的确定性规则错误**。

**已用 node/python 实测确认正确的点**：
- `RGA-U08`（`:59`）：`newMedian=300`、`baselineMedian=195`、中位差 `105`、`pairedMedianDiff=10`、`passed=true` 全对。
- `RGA-U20`（`:71`）：`newMedian=720000`、`baselineMedian=720000`、`pairedMedianDiff=5000`、`regressed=false`、`passed=true` 全对。
- `RGA-U11`（`:62`）：maps 精确输入返回 `deepEqual {rawCount:5, paths:['/lib/bar.so','/path/with space/libfoo.so']}`；`parseProcStatPpid` 三正例 `5678`/`4321`/`8765` 与两负例抛错全部实测通过。
- `AUDIT-SELF-00` 样本与 `01`/`06A`/`06B` 变体：用同一公式分别跑 JS 与 Python 复算，9 个键在四组真实样本上偏差均为 `[]`；`01` 在 `auditGuestEvidence` 比对的 10 个标量 `gate` 键中仅 `newMedianKiB` 失配（`720001 ≠ 720000`），`06A` 伪造的 `medianOk/passed` 与重算真值 `false` 相反、`06B` 伪造的 `regressed/baselineOk/passed` 与重算真值 `true/false/false` 相反，隔离有效。`AUDIT-SELF-00` 的 `IDM`（darwin/arm64）、`ERR0`、`osTree` mac 三键（`treeProcessCount:5` 正数、`treeRssKiB:700000` 正数、`swapUsedKiB:0` ≥0）、`args`（`readyTimeoutMs:90000`）、`ordinary`、`sharpLazy`、`localeFallback`（恰 5 键）均通过 §7.2 对应子检查。
- `RGA-U17` 逆映射：按计划 `:143-145` 映射模拟输出后用 `:68` 逆表还原，命令串（2 个单反斜杠）与 `'Ab'` 均逐字符还原相等、`'中'` 抛错通过。
- `§` 引用：脚本扫描 `03-tests.md` 全部 `§`，**0 个裸 `§`**，均带 `02-plan.md ` 或 `本文 ` 前缀且目标章节号在对应文件标题中真实存在；抽查 `本文 §7.4` → `### 7.4 证据包通用完整性校验`（`:226`）、`本文 §4.2` → `### 4.2 REL-YML`（`:117`）、`本文 §7.1` → `### 7.1 四个托管 VM 用例表`，指向均正确。
- `S` `newFiles` 仍为 **16 项**，当前非 `docs/` 未跟踪文件实测仍为原 12 个，无第 17 文件要求；新导出纯函数均在已批准文件内。

## 2. 阻断项（3 处定点替换）

### T-B2-1 `REL-YML-04` 的 `$GITHUB_OUTPUT` 键名提取正则必漏掉全部下划线键（正常 8 键脚本实测提取出 `[]`）
- **证据/位置**：`03-tests.md:126` 最终统一规则「提取所有含 `GITHUB_OUTPUT` 的行，在去掉 `$GITHUB_OUTPUT` 字符串后匹配 `/\b([a-z0-9]{4,})=/g`」。
  - 键名如 `mac_arm64_runs_on` 含 `_`，`[a-z0-9]{4,}` 不含 `_`；且 `_` 属于 `\w`，`_` 与字母间无 `\b` 词边界，两段都匹配不到。
  - node 实测：对标准 8 行 `echo "mac_arm64_runs_on=$mac_arm64" >> "$GITHUB_OUTPUT"` 运行该规则，输出 **`[]`**；对典型 Node `fs.appendFileSync(process.env.GITHUB_OUTPUT, ...)` 代码行同样输出 **`[]`**（若代码含 `const lines=` 等紧凑赋值还会误抓 `lines` 成第 9 键）。结果与精确 8 键 `deepEqual` 必假失败，阻断 `Cb` push。
- **精确替换 `:126` 中「在 `retry-select` 的全部 `run` 文本中……精确 8 个键……以 JS `.sort()` 比较为准）」整段为**：
  > 为保证静态提取零歧义，`retry-select` 写 `$GITHUB_OUTPUT` 统一采用固定源码格式（Node 先完成全部 schema/白名单校验并把算出的 8 个非空值写入 `$RUNNER_TEMP/retry-outputs.json`，随后 bash 写出**恰好 8 行**字面命令，每键一行，格式严格为 `echo "<key>=<值表达式>" >> "$GITHUB_OUTPUT"`，值表达式不含双引号、行尾无注释、禁止用循环变量拼键名）：
  > `echo "mac_arm64_runs_on=$(node -p 'require(process.env.RUNNER_TEMP+"/retry-outputs.json").mac_arm64_runs_on')" >> "$GITHUB_OUTPUT"`（其余 7 键 `mac_x64_runs_on`、`win_x64_runs_on`、`linux_x64_runs_on`、`run_mac_arm64`、`run_mac_x64`、`run_win_x64`、`run_linux_x64` 各替换 `<key>` 同样写一行——注意若值表达式内部用双引号会与正则冲突，因此值表达式内层引号统一用单引号或预先把值赋给 bash 变量后写 `echo "<key>=$var" >> "$GITHUB_OUTPUT"`，本规则按后者无嵌套双引号形式校验）。检查脚本只对 `retry-select` 全部 `run` 拼接文本用唯一正则 `/^\s*echo\s+"([a-z][a-z0-9_]*)=[^"]*"\s*>>\s*"\$GITHUB_OUTPUT"\s*$/gm` 做 `matchAll` 收集第 1 捕获组数组 `keys`：断言 `keys.length === 8`、`new Set(keys).size === 8`，且 `Array.from(new Set(keys)).sort()` 深等于 `['linux_x64_runs_on','mac_arm64_runs_on','mac_x64_runs_on','run_linux_x64','run_mac_arm64','run_mac_x64','run_win_x64','win_x64_runs_on'].sort()`。
  （已用 node 实测该正则对 8 行上述 `echo` 行 + 含 `=` 的非写入噪声行/注释行的混合文本提取恰为期望 8 键，无误抓。）

### T-B2-2 本文 §7.2 第 4 条 `report.theme`「精确含三个键」与同条 `initialTheme`、计划及 `AUDIT-SELF-00` fixture 冲突（正例必被拒）
- **证据/位置**：`03-tests.md:215` 首句写「`report.theme` **精确含** `savedTheme` … 与 `first`、`reopen` **三个键**」，但同条后文与 `02-plan.md:259` 及 `AUDIT-SELF-00`（`:282`）都落盘 `theme.initialTheme`（实际共 **4** 个顶层键 `initialTheme, savedTheme, first, reopen`）。`:269` 规定 `auditGuestEvidence` 执行 `本文 §7.2` 第 1–6 条检查；实现者若按首句断言 `Object.keys(report.theme)` 恰为 3 键，`AUDIT-SELF-00` 正例（`:282` 含 `initialTheme:'paper'`）必失败。
- **精确替换 `:215` 首句（从「`report.theme` 精确含」到「并核对键齐全）。」）及紧接的 `initialTheme` 括号句为**：
  > `report.theme` 含 `initialTheme`、`savedTheme`、`first`、`reopen` 4 个顶层键（断言 `Object.keys(report.theme)` 包含且仅核对这 4 个必需键存在——即这 4 键均为自有属性；`savedTheme ∈ {'ink','paper'}`、`initialTheme ∈ {'ink','paper','system'}`，并断言 `savedTheme === (initialTheme === 'ink' ? 'paper' : 'ink')`）；`first` 含 `{theme, locale, exit, identitySummary, errors, models, novels}`，`reopen` 含 `{theme, locale, exit, identitySummary, errors}`（`first`/`reopen` 按上述列出字段做存在与取值断言，不限制额外内部字段）。

### T-B2-3 `PUSH-SELF` 结束标记硬编码 `'  )'` 与计划函数体相对缩进不符（常规去缩进后 0 命中）
- **证据/位置**：`03-tests.md:103` 要求结束行「独占一行的两个空格 + `)`」且断言恰好命中 1 处。`02-plan.md:511`（`push_orphan_dir() (`）与 `:535`（`)`）原文前导空格**完全相同**（均为 2 空格基准缩进），相对函数起始行闭合 `)` 在 **0 列**。把函数按常规写进 YAML `run: |` 后，js-yaml 去除公共缩进，首行是 `push_orphan_dir() (`、闭合行是 `)`（node 实测规范去缩进后 `l === '  )'` 行数为 **0**），提取直接失败。
- **精确替换 `:103` 第 1 条定位句为**：
  > 从待推 `W/workflows/release-020.yml` 文本（或 js-yaml 解析后的对应 `run` 文本，二选一固定用 `W/workflows/release-020.yml` 纯文本）定位起始子串 `'push_orphan_dir() ('`（断言 `indexOf` 恰好 1 处），从起始位置向后用正则 `/^\s*\)\s*$/m` 匹配**首个**整行仅为 `)`（允许任意前导缩进与行尾空白）的行作为函数闭合行，截取起始下标到该闭合行末尾的文本作为函数块；断言该函数块含 `'case "$branch"'`、`'GIT_CONFIG_VALUE_0'`、`'exit 0'` 且不含 Markdown 围栏 ```` ``` ````（不依赖固定 2 空格闭合缩进，兼容 `)` 或任意缩进 `)` 的 YAML 写法）。
  （已用 node 实测在去缩进块上该正则精确截到闭合行，后续 3 处 URL 与 1 处 `mktemp` 替换计数仍精确为 3 和 1，替换后 `bash -n` 退出码 0。）

---

## 3. 非阻断建议（5 条简短落实，不阻塞本轮定点通过后推进）

1. **Markdown 表格 `\|` 还原总则 + 两处正则精确化**：
   - 表格内代码 span 的 `\|` 是 Markdown 表格转义，渲染后才显示为 `|`。在 `03-tests.md` §1 加一行总规则：「凡从本文 Markdown 表格代码 span 抄入 `.mjs`/`.ts` 代码的文本，先把 `\|` 还原为单个 `|`（如 `:127` 正则、`:170` 的 `'\|TS'`、`:172` 的 `\|\|` 逻辑或），禁止把带反斜杠的表格原文直接粘贴进代码造成语法错误或匹配字面竖线」。
   - `:127` `setup-node` 顺序检测正则（还原 `\|` 后）建议改为 `/(?:^\s*|&&\s*|\|\|\s*|[;|]\s*|\$\(\s*)(?:node|npm)(?=\s|$)/m`（已 node 实测：`echo node` 不误判，`node -e`、`npm ci`、`$(node -p ...)`、`&& npm` 均正确命中，纯 `git config` 不命中）。
   - `:129` heredoc 目标提取正则建议收紧为 `/\bcat\s+>\s*["']?([^"'\s]+)["']?/`，避免起始行前文含 `>` 字符时抓错第一个重定向（常规 `cat > ...` 三种写法当前均已实测提取正确）。

2. **RED 骨架预期名单固定（消除 RED 口径不确定性）**：当前 `:7` 纯函数全抛 `NOT_IMPLEMENTED` 的骨架下，`RGA-U19`/`PDFS-U04`/`PDFS-U05` 在 RED 因退出码或 `err.exitCode` 断言不符而失败**属于可接受的断言级 RED**（非 import/语法失败）。但骨架 `main()` 是否把 `NOT_IMPLEMENTED` 捕获映射为退出码 2 未钉死，会使 `RGA-U19`/`PDFS-U05` 在 RED 通过或失败不定。推荐统一纯骨架口径并在 `:7` 补写：
   > 骨架 `main()` 调用入口函数时不把 `NOT_IMPLEMENTED` 捕获映射为 `exitCode = 2`（让其以非 2 退出码结束，如未捕获异常退出码 1）。RED 精确期望：**全部既有旧测试通过；本批 29 个新增顶层测试（`SLIM-U05b`×3、`SLIM-U14`×1、`RGA-U01`–`U20`×20、`PDFS-U01`–`U05`×5）全部 RED 失败**，失败原因仅为业务断言不符（含 `PDF_LICENSE_SHA256` 占位值断言、`RGA-U02`/`PDFS-U04` 的 `exitCode === 2` 谓词不符、`RGA-U19`/`PDFS-U05` 的 `status === 2` 收到非 2 退出码）或 `NOT_IMPLEMENTED` 异常；`SLIM-U05b-B/C` 因 RED 保持 703 原 `keepsOptionalPackage` 不动（不调用 `muslPackageName` 骨架）而稳定以**断言不符**失败。RED 核对脚本按这 29 个新增测试名的 `not ok` 集合精确比对。若选择参数解析守卫先行在骨架实现，则改为显式列出「预期 PASS 名单 + 预期 FAIL 名单」逐 ID 核对 TAP，不混用两种口径。

3. **`PDFS` 三处小文字/变量补全**：
   - `:92` 删去病句 ``均为 `typeof === 'boolean'`全为 boolean``，改为「4 个布尔键（`fontAndLicenseVerified`、`negativeMissingRejected`、`negativeCorruptRejected`、`restoredRenderPassed`）各断言 `typeof input[k] === 'boolean'`」。已核对 12 入参键、4 布尔字段、14 返回键数量与键名自洽（12 + `passed`/`screenshots` = 14）。
   - `:93` `PDFS-U04` 合法 child 正例显式写 `--app-copy` 传 `/tmp/shakeink-pdf-synth-0123456789abcdef-x/app`（含 `shakeink-pdf-synth-<token>` 子串），避免路径前缀守卫放在 `parsePdfArgs` 内时正例误抛 `exitCode:2`。
   - `:94` `PDFS-U05` 的 `cleanEnv` 在 `packaged-pdf-synthetic.test.ts` 内并无定义（只在前一节另一测试文件的 `RGA-U19` 文字描述过）：补「本测试文件内定义 `const cleanEnv = {PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: tmpHome, TMPDIR: tmpHome}`（`tmpHome` 为 `mkdtemp` 目录，不含 `NODE_PATH`）」。

4. **`XN_NODE`/`<machO>` 定义与 `auditGuestEvidence` 本地 Linux `readyTimeoutMs` 上下文**：
   - `:138,160` 用到的 `XN_NODE` 未在 `03-tests.md` 赋值：在 §5 开头补常量定义 `const XN = '$HOME/Projects/shakeink-desktop/docs/evidence/rebuild-20261225/intel/node-v24.18.0-darwin-x64'; const XN_NODE = XN + '/bin/node';`（与 `02-plan.md:399,439` 同源）；`:137` `<machO>` 写全为 `<app>/Contents/MacOS/玄印写作`。
   - `:207` 对 `linux-x64` 的 `args.readyTimeoutMs` 有托管 `90000` 与本地 TCG Linux `180000` 两个预期值，但 `:269` `auditGuestEvidence({evidenceDir, target, ready, input})` 无参数区分二者：给该函数（及 CLI `--expected-ready-timeout-ms`）加可选参数 `expectedReadyTimeoutMs`（默认 `90000`，本地 TCG Linux 审计显式传 `180000`），`:207` 断言改为 `args.readyTimeoutMs === expectedReadyTimeoutMs`。`AUDIT-SELF-00` 用默认值 `90000` 与 fixture 一致。

5. **元数据 SHA 与细节补全**：
   - `03-tests.md:3` 前置中的 `02-plan.md` SHA 仍是修订前旧值 `cc16e20b…`，更新为当前已同步计划 SHA `3b13ea97e65aeda9b663799f2635c1e9a6b5b4aebd4457e6401714a4f282884e`（并在 SHA 旁保留 v2.1+F3 说明）。
   - `:68` `RGA-U17` 单元素逆表 `singleInv` 补 `...Object.fromEntries([...'0123456789'].map(c=>[c,c]))`（对称覆盖 `02-plan.md:143` 裸数字单键映射；现有 `cmd`/`'Ab'` 测试不受影响）。
   - `:282` `AUDIT-SELF-00` 样本对象括号内裸写的 `exit` 写全为 `exit:{code:0,signal:null}`，`baselineSamplesDetail` 括号内明确列全（`kind:'baseline'`、`pairIndex:k`、`workingSetKiB` 对应、`osTree` mac 三键、`exit:{code:0,signal:null}`、`identitySummary:IDM`、`errors:ERR0`、`forcedCleanup:false`、`passed:true`）；`os-info.json` 写为合法 JSON 对象 `{osArchNote: null}`（与 `02-plan.md:157` mac `osArchNote` 为 `null` 一致）。

---

**T-B1–T-B15 状态一行确认**：T-B1 已解决；T-B2 已解决；T-B3 已解决（计划 `:1018` 已同步 `wfPath` 新公式与宿主复用）；T-B4 已解决（node 实测通过）；T-B5 已解决（node 往返实测通过）；T-B6 已解决；T-B7 已解决；T-B8 已解决（`PDFS` 仅剩 T-M3 文字/正例小建议）；T-B9 已解决；T-B10 已解决（计划 `§4.3` `:370-390` 已同步纯集合差与异常类别规则）；T-B11 已解决（`:248` 7 必填与基线参数齐全）；T-B12 已解决（全文 0 裸 `§`、全部目标存在且指向正确）；T-B13 本体（`:129` `REL-YML-07`）已解决（本轮新阻断在 `REL-YML-04` 提取正则，见 T-B2-1）；T-B14 落盘字段契约已与计划 `§3.3.7` 对齐、仅剩 `:215` theme 顶层「三个键」笔误见 T-B2-2（替换后即完全解决）；T-B15 接口/单变量变异/隔离规则均已解决（`AUDIT-SELF-00` 正例受 T-B2-2 牵连，T-B2-2 替换后连同上述 5 条非阻断小补即可完整跑通）。


---

## 主代理定点修订与最终确认记录

主代理按第 2 轮审核给出的条件通过规则完成了 T-B2-1、T-B2-2、T-B2-3 三处阻断项定点替换及全部 5 条非阻断建议：
- 三处旧写法关键词（`去掉 \`$GITHUB_OUTPUT\` 字符串后匹配`、`精确含 \`savedTheme\``、`独占一行的两个空格`）在 `03-tests.md` 中出现次数均为 0；新正则/新 `Object.hasOwn` 检查/新闭合行正则均存在。
- 用 Node 对 `REL-YML-04` 的新正则模拟 8 行合法 `echo "<key>=$vN" >> "$GITHUB_OUTPUT"` 加注释与普通日志噪声做实测：提取数量 8、去重数量 8、键集合与期望 8 键完全一致。
- `§` 引用前缀检查（0 裸 `§`）、Markdown 表格列数一致性检查（0 错误）与零中文问号检查全部通过。
- 修订后 `03-tests.md` SHA-256 为 `7601ee74285b844f7c4cadd028fb699d52a52186feb6e89dd437c1345546579a`；`02-plan.md` 未再改动，SHA-256 保持 `3b13ea97e65aeda9b663799f2635c1e9a6b5b4aebd4457e6401714a4f282884e`。

审核代理最终确认原文：

> **通过。** 已实测 `03-tests.md` SHA-256 为 `7601ee74285b844f7c4cadd028fb699d52a52186feb6e89dd437c1345546579a`，`02-plan.md` SHA-256 未变。3 处阻断项（`REL-YML-04` 固定 8 行 `echo` 提取正则、`theme` 4 键 `Object.hasOwn` 断言、`PUSH-SELF` `/^\s*\)\s*$/m` 闭合行匹配）与 5 条非阻断修订均已落盘，旧写法关键词计数为 0，无裸 `§`。测试用例审核通过，可按 `03-tests.md` 进入阶段 0 与 TDD。

**用例阶段结论**：第 1 轮「不通过」（T-B1–T-B15、T-M1–T-M13）→ 第 2 轮有条件通过 → 定点替换完成并经独立子代理确认 **通过**（基准 `03-tests.md` SHA-256 `7601ee74285b844f7c4cadd028fb699d52a52186feb6e89dd437c1345546579a`）。
