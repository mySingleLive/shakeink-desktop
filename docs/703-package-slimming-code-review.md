# 703 程序包瘦身 · 独立代码审核

审核方式：独立子代理（只读），2026-12-25。审核对象：本轮全部改动文件（清单见[实施记录](703-package-slimming-implementation.md)）。以下为子代理返回的原文；主代理核实与修订见文末。

---

我先确认实际改动范围与约定，再逐项核对裁剪规则、sharp 加载与测试质量。全程只读，不构建、不打包、不启动应用。

# 703 程序包瘦身 · 独立代码审核（只读）

## 1. 结论
**有条件通过**。裁剪顺序、路径安全、sharp 按需加载在当前状态下自洽，并被三个真实 mac 打包产物佐证；但存在 1 项验收基线风险、4 项确定缺陷（其中 2 项当前不可达），且 Linux/Windows 分支与全量用例在只读约束下无法由我验证。

## 2. 阻断项
**B1 审核期间工作区仍在变更，验收基线不固定**
- 证据：`scripts/runtime-dependencies.mjs`(05:48:43)、`scripts/measure-package-size.mjs`(05:49:01)、`tests/unit/package-slimming.test.ts`(05:48:29)、`docs/703-package-slimming-implementation.md`(05:49:10) 均在我开始(05:46)后被写入；审核中新增第三产物 `release/.staging/local-arm64-et1XIc`（`prunedDirectories: 8`）。我最初读到的版本无 `removeEmptyDirectories`/`prunedDirectories`。
- 影响：我两条中间判断（缺 `rmdir` 导入、缺 ditto 参数）被并发修改推翻；任何"通过"只对某快照成立。
- 建议：冻结工作区后重跑全量用例与一次打包再定稿。本报告以 05:49 后状态为准。

## 3. 主要问题
**M1 保留集为空时裁剪与验包互相矛盾**（确定缺陷，当前不可达）
`runtime-dependencies.mjs:221` `if(!keep.length)return []` 不裁剪；`inspect-packaged-app.mjs:76` 却把包内全部 `query_compiler_*` 判为"多出"抛错；`packaged-resource-probe.cjs:33` 另断言清单必须引用 wasm 编译器。触发：清单不再引用编译器时既不裁剪也无法验包。建议：保留集为空时按"全部清单外"裁剪，或两侧共用同一降级判定。

**M2 探针负例不受同名开关控制**（确定缺陷）
`packaged-resource-probe.cjs:39-40` 无条件断言"无多余、无缺失"，而 `verifyProjectResources`(`inspect-packaged-app.mjs:76/81`) 受 `slimmingRules()` 控制；探针为独立子进程，规则恒为默认全开。关闭 `queryCompilers` 时裁剪保留、验包降级放行，探针仍失败 → 打包失败。建议：规则状态经环境变量传入探针并同样降级，或删除"关闭即降级"承诺。

**M3 旧包无法再通过验包/探针**（行为变更，需决策）
新负例使任何含清单外编译器的包（`release/0.2.0`、基线包 `local-arm64-iWacYS`）在 `inspectPackagedApp`/`verifyPackagedDependencies` 下失败；`tests/packaging/packaged-resources.test.ts` 默认路径 `release/mac-arm64/玄印写作.app` 不存在，用 `SHAKEINK_TEST_PACKAGE_APP` 指向旧包即失败。已确认仍可通过：`packaging-113-review.test.ts`（夹具无 `@prisma/client/runtime` → `compilerNames` 为 null 跳过；pdfjs 仅含封存文件）、`verify-novel-import-pdf-package.mjs`（先裁剪后校验，三次准入断言仍成立）。建议明确"仅新包可验"口径或让负例可对历史包关闭。

**M4 `skipped` 语义与实际删除不一致**（确定缺陷，Linux 嵌套安装时）
`runtime-dependencies.mjs:179` 记录 `skipped`，但删除只遍历 `packageDirectories()`（仅顶层与 `@scope`）；位于 `node_modules/*/node_modules/*` 的 musl 变体会记入 `skipped` 却不删除，与"不得保留"相悖；`skipped` 在方案中无定义，`SLIM-U05` 也未断言。建议删除时一并处理 `skipped` 路径。

## 4. 次要问题
- **S1** `runtime-dependencies.mjs:306` 用非递归 `rm` 删 `prunedFiles`；若清单外条目是目录，将在 `capability.used=true` 且已删包之后抛 ERR_FS_EISDIR（半裁剪）。建议删除前 `lstat` 拒绝目录。
- **S2** pdfjs `package.json` 回写(:288-294)发生在全部校验之前；虽限于 capability 绑定的新 staging 且失败即中止，建议注释写明"仅保证删除前完成校验"。
- **S3** `SLIM-U09b` 的 `expectations`(`tests/unit/sharp-lazy-loading.test.ts:160-171`) 未覆盖 `application-restore.ts` 两处——唯一"加载失败落到 finally 后上抛"的使用点；实施记录 §2.3 已披露，但 `docs/703-package-slimming-test-cases.md:82` 仍列该行。
- **S4** `SLIM-U06` 的 `strictEqual(loadSharp(), loadSharp())` 在同用例已成功加载后断言，恒真，未证明冷缓存并发共享。
- **S5** 中位数口径不一：`benchmark-release.mjs` 用 `values[floor(n/2)]`（偶数取上中位），成对驱动声明"偶数取中间两数均值"。
- **S6** `measure-package-size.mjs` 的 `logicalBytes` 不含符号链接/目录；`gzipEstimateBytes` 为单条 gzip 流跨文件压缩，不能与 ZIP 直接比；`--zip` 会先 `unlink` 目标路径。

## 5. 已核对且认为正确的要点
- 语言包规则与 electron-builder 逐字一致（`node_modules/app-builder-lib/out/electron/ElectronFramework.js:75-93`），`unexpectedLocaleFiles`(`packaging-slimming.mjs:53`) 等价；实测 `locales.kept=["en.lproj","zh_CN.lproj"]`，`*_MASCULINE` 等变体已被 builder 删除，mac 路径(`inspect-packaged-app.mjs:152`)存在且通过。
- 删除前完成全部校验：`capability.used=true`(:304) 位于 `verifyRuntimeDependencies`、两个 plan、`treeBytes`、`packageAt` 之后、首个 `rm` 之前；SLIM-U03/U04/U05 分别断言缺编译器/封存被篡改/只剩 musl 时文件数不变。
- 路径安全：`plainChain`/`regularBytes` 拒绝符号链接与越界；`packageAt` 逐级校验并以 `inside(appRoot,candidate)` 杜绝父目录回退；`assertDependencyTree` 删除前拒绝 node_modules 内任何链接；`treeBytes`、`removeEmptyDirectories` 用 `lstat` 不跟随链接，后者仅 `rmdir` 空目录。
- 二次 `verifyRuntimeDependencies` 的 `removed` 为空成立（真实构建通过）。
- sharp：全仓搜索确认 8 个使用点，仅剩类型导入(`image-generation.ts:3`、`avatar-assets.ts:5`、`shared/sharp.ts:1`)；`preview-image.ts` 三处 `sharp(`(:50/:119/:145) 由同块两处 `loadSharp()` 覆盖；加载器(`sharp.ts:17-22`) 成功缓存、失败清空、调用点均 await，无未处理拒绝；三个产物清单 sharp 均为 `dynamic-import`。
- Node 兼容：`engines >=24 <25`；实测 v24.18.0 下 `require(esm)` 无 stderr（探针 `stderr.trim()` 判空不会误杀），`--experimental-import-meta-resolve` + 两参 `import.meta.resolve('sharp',parent)` 解析到 `node_modules/sharp/lib/index.js`，与 CJS `require.resolve` 一致——本次首次激活的 ESM 分支安全。（v22.12.0 会输出 ExperimentalWarning 使探针失败，但不在 `engines` 内。）
- 产物佐证：最新包 pdfjs 203 文件（201 封存全在且摘要校验 + `LICENSE`/`CODE_OF_CONDUCT.md`），无未封存文件、无空目录；`@prisma/client/runtime` 仅剩清单引用的 2 个编译器。
- 基准脚本 `isMain` 守卫使导入无副作用，报告字段只增（`swap`、`medians`）；`measure-package-size.mjs:98` 已带 `--norsrc --noextattr --noqtn --noacl` 与 `cleanEntries` 自检。

## 6. 需要补充的测试或验证
1. 冻结后重跑全量用例：我受只读约束未运行任何测试/构建，"24/24、11/11 GREEN"与 NI-PDF15 未经我验证（`docs/evidence/package-slimming-20261225/` 存在但被 `.gitignore` 忽略）。
2. Linux/Windows：`verifyPackagedLocales` 的 `locales/*.pak` 分支无用例、无产物；libc 过滤在真实 Linux 包上的行为未验证。
3. 补 M1（保留集为空）、M2（规则关闭时探针）用例。
4. 补 `application-restore.ts` 两处的加载/解码失败等价性探针。
5. 在真实 Linux 包上复核 PDF 导入、数据库恢复与图片处理未被裁剪影响。

**VERDICT: PARTIAL**（代码层面有条件通过；全量用例与 Linux/Windows 分支因只读约束未能验证，且审核期间工作区仍在变更）

---

## 主代理核实与修订（2026-12-25）

| 审核项 | 核实结果 | 修订 |
|---|---|---|
| B1 审核期间工作区变更 | 属实：审核期间主代理补了空目录清理与 ditto 参数 | 修订完成后冻结工作区，重新构建、打包并重跑全量用例与真实应用验证；最终结论只对冻结后的快照成立 |
| M1 保留集为空 | 属实 | `unexpectedCompilerFiles` 在保留集为空时返回空（与裁剪"不删除"一致）；探针在保留集为空时跳过编译器检查；SLIM-S 增加对应用例 |
| M2 探针负例不受开关控制 | 属实 | `packaging-slimming.mjs` 启动时读取 `SHAKEINK_SLIMMING_RULES`；`verifyPackagedDependencies` 把当前规则写入子进程环境；探针按同一开关判定；新增环境变量用例 |
| M3 历史包无法验包 | 属实 | 保留负例，但提供统一关闭方式：设置 `SHAKEINK_SLIMMING_RULES='{"queryCompilers":false,"pdfjsUnsealed":false}'` 或调用 `configureSlimmingRules`；方案 §3.2 与用例文档写明"历史包需先关闭两条规则" |
| M4 嵌套 musl 变体 | 属实 | 裁剪同时删除 `skipped` 路径，`removedPackages` 取 `removed ∪ skipped` 去重；新增嵌套用例 |
| S1 目录型多余条目 | 属实 | `planCompilerPrune` 在删除前用 `lstat` 拒绝目录与符号链接 |
| S2 pdfjs 元数据回写时机 | 属实 | 补注释：这是唯一先于校验的写入，只发生在本次 capability 绑定的新 staging，不触碰旧产物 |
| S3 `application-restore` 未做行为探针 | 属实（用例文档已写明） | 保持结构断言覆盖；文档措辞已明确该两处不在行为探针表内 |
| S4 冷缓存并发共享 | 属实 | SLIM-U06 改为在独立子进程里对冷模块断言 `first === second`，失败不缓存另用一个独立子进程 |
| S5 中位数口径 | 属实 | `benchmark-release.mjs` 保持原有取法（命令行历史行为不变）；成对驱动使用"偶数取中间两数均值"，两者差异写入实施记录 |
| S6 测量口径 | 属实 | 测量脚本输出字段已区分逻辑字节（不含符号链接与目录）、单条 gzip 流估算与真实 ZIP；文档写明 gzip 估算不能与 ZIP 直接比较 |

审核提出的"需要补充"中，Linux/Windows 真实包验证取决于尚未确认的验证范围（见方案 §7）；其余各项已在本轮补齐。
