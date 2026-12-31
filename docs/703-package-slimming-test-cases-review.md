# 703 测试用例独立审核（第一轮）

审核方式：独立子代理（只读），2026-12-25。审核对象：`docs/703-package-slimming-test-cases.md` 第二版。以下为子代理返回的原文；主代理核实与修订见文末。

---

我先读取项目约定与四份待审文档，再逐项核对源码与现有夹具。

已完成只读核对（未修改/创建任何文件，未构建、未打包、未启动应用，未访问网络；仅读取源码、测试与 `release/.staging`、`.analysis` 产物）。

# 703 瘦身测试用例独立审核

## 1. 结论

**不通过**（用例文档需修订后复审）。覆盖框架基本完整、多数用例可执行，但有 4 项阻断缺陷：其中两项会让错误实现静默通过，两项使既定验收线不可执行或自相矛盾。

## 2. 阻断项

**B1 SLIM-P05 自相矛盾且不可执行**
- 问题：要求 `npm run test:package`「零失败、零跳过」，同时允许把 macos-trust 记为「未运行」。
- 证据：`ls release` 仅有 `0.2.0`、`.staging`、`.analysis`；`tests/packaging/macos-trust.test.ts:14,30` 的 `skip` 只针对非 darwin，样本缺失时 `lstat`/`sha256` 直接失败（2 个失败，非跳过）。glob `tests/packaging/*.test.ts` 必然包含它。
- 建议：拆成两条——(a) 排除 macos-trust 的子集要求零失败零跳过；(b) macos-trust 单独记「未运行＋缺失样本证据」，并断言新包不得写入 `release/mac-arm64`（会破坏 MACREL-11 固定 sha256）。

**B2 SLIM-U05/U06 依赖方案未定义的注入点，RED 不可达**
- 问题：用例要求「注入的加载器」「宿主 glibc 的 linux 目标」，但方案里 `loadSharp(): Promise<Sharp>` 无参数、`verifyRuntimeDependencies(appRoot)` 单参数。
- 证据：`scripts/runtime-dependencies.mjs:145`（单参数）；本机 `process.report.getReport().header.glibcVersionRuntime` 实测 `undefined`（darwin），宿主 glibc 分支在本机无法触发；`scripts/packaging-runtime.mjs:38-39` 强制目标平台＝宿主平台。
- 建议：明确 `loadSharp(loader = () => import('sharp'))` 与 `verifyRuntimeDependencies(appRoot, {targetPlatform, hostLibc})`；补「darwin 宿主判定为无法判定并记录原因」断言（方案 §2.4 的「记录原因」目前无用例）；SLIM-U06 写明 `p1 === p2`（实现为 `async` 会失败）。

**B3 SLIM-U09 不足以保证「加载失败落入原 catch」，且基线会退化**
- 问题：「同一 try 块内存在 `loadSharp()`」不要求它文本序在前、也不排除嵌套函数/内层 try；「与改动前一致」若取 git HEAD，实现提交后退化为自比较，必然空过。
- 证据：`avatar-assets.ts:169-178`、`chat/images.ts:43-55`、`workspace-assets.ts:44-48`、`chat-attachments.ts:30-46` 的 catch 各自映射不同错误；`application-restore.ts:119-121,215-217` 无 try。
- 建议：改为「每个 `sharp(...)` 的最近外层 try 内存在文本序在前的 `loadSharp()`，且二者间无嵌套函数/内层 try」；把「改动前」换成显式期望顺序或固定快照哈希；并新增行为用例（注入失败 loader，断言 9 行映射：IMAGE_RESPONSE_INVALID / failed / INVALID_IMAGE / 图片类型或内容无效 / unavailable() / 图片内容有误或像素过大 / 向上抛出 / ContentError INVALID_IMAGE）。

**B4 SLIM-N03 主进程缓存不覆盖服务线程，且无全新空根前提**
- 问题：服务是主进程内 worker（`desktop/main/index.ts:412`），各线程独立模块注册表，主线程 `_cache` 看不到服务线程的 sharp；未要求全新空 `SHAKEINK_TEST_ROOT`，启动期若处理图片则断言不稳定。
- 证据（实测 Node 24.18）：动态 `import('sharp')` 确实写入 `require('module')._cache`（14 条），`process.getBuiltinModule('module')._cache` 为同一对象，`lsof -p` 可见 `libvips` 与 `sharp-darwin-arm64.node`；基线包内文件名为 `@img/sharp-darwin-arm64/lib/sharp-darwin-arm64.node`、`@img/sharp-libvips-darwin-arm64/lib/libvips-cpp.8.17.3.dylib`。
- 建议：以 lsof（进程级）为主判定，`_cache` 仅作主线程辅助；补「包内两入口产物无 `require(\"sharp\")`、含 `import(\"sharp\")`」静态断言；写明全新空根。

## 3. 主要问题

**M1 SLIM-U02/U03 与既有行为冲突**：`prunePackagedDependencies` 会按 roots 重写包内 `dependencies`（`release-optimization.test.ts:57` 断言只剩 `root`），「与裁剪前一致」会误失败；SLIM-U03「`prunedFiles` 为空」在 pdfjs 规则同时启用时不成立（应改为「不含 `query_compiler*`」）。现有 `fixture()` 在 `createPruneSession` 时快照 manifest（`runtime-dependencies.mjs:36-41,186-188` 要求三处字节相同），无法在 `run()` 内改清单，必须新写夹具——「仿 fixture」需写明。

**M2 SLIM-U07 选项与真实构建不一致**：缺 `target:'node24'`、`define/banner`、`bundleNextServer`（`scripts/build-desktop.mjs:15-17`）。实测 `dist/main/index.cjs:8824-8826` 保留真实 `await import(...)`，metafile external kind 已被 `writeRuntimeDependencyManifest` 使用（现清单 sharp=`require-call`，另各有 3 个 `dynamic-import`）→ 建议复用真实选项或直接断言 `dist` 产物与清单。另「只允许 `import type`」比方案 §2.5 宽松，M3 未被约束；无用例覆盖 `npm run typecheck` 与 `typecheck:foundation`（方案 §4.3）。

**M3 SLIM-N04 无驱动、无「裁剪前」参照**：`scripts/acceptance-packaged-macos.mjs` 对 avatar/preview/attachment/scene 零命中，且绑定 `release/mac-arm64` 与冻结哈希（`:16-24`）；`smoke-work-images.mjs:18` 等以 `args:[resolve('.')]` 启动开发态。建议明确新驱动，并对基线包与优化包各跑一次同断言对比。

**M4 覆盖缺口**：§2.6 无任何用例（也未写「不纳入」）；§3.1 的 `package-static-*.json` 记录 `prunedFiles/removedPackages` 无断言；§3.2/§3.3 的「清单之外 `query_compiler_*` 不得存在」负例无用例（`inspect-packaged-app.mjs:110`、`packaged-resource-probe.cjs:29` 仍硬编码 postgresql 文件名，无用例证明已改为按清单推导）；§3.5「原脚本命令行行为与报告字段不变」无用例（`benchmark-release.mjs` 为顶层副作用脚本，导入即执行）；封存清单不得修改无用例（`novel-import-pdf-resources.ts:10`）；§2.1/§2.5 回滚无用例（SLIM-P06 只覆盖三条开关）；§6 台账无用例。

**M5 SLIM-N05 验收线与调研数据不匹配、且无未达标语义**：调研 §4.2 单进程探针 sharp 仅 +16.0 MB，libvips 在同一进程内被两线程共享映射，Browser 降 20 MB 属边界；调研 §4.1 同包三次 Browser 333–391 MB（±29 MB）、首次启动偏低 0.80 GB。建议记录每对差值与离散度，并写明「未达 20 MB 记为未达标/未验证，不得记为通过」（SLIM-P05 有此口径，N05 没有）。

## 4. 次要问题

- SLIM-S01–S03 未定义输入产物与工具（`inspectPackagedApp` 仅 darwin，`:99`）；建议改为 `scripts/packaging-slimming.mjs` 导出的平台无关纯函数＋夹具单测，SLIM-P01–P03 复用。
- SLIM-U01 用 `assert.equal` 比较数组应改 `deepEqual`；SLIM-P01 的「若含 `zh.lproj` 则一并保留」在当前 Electron 不发生（基线 220 个 `.lproj` 无 `zh.lproj`），但规则 `wanted.startsWith(language+'_')`（`ElectronFramework.js:88-93`）意味着将来会保留，字节数会变。
- SLIM-U10 非 RED（改动前即通过），应标为回归；`decodeSceneImage` 确可从 `src/lib/services/scene-image` 直接导入（`tests/unit/workspace-assets-review.test.ts:11` 已导入同模块），`ContentError` 具 `code/status`（`src/lib/content-errors.ts:2-7`），10 MB 上限在 try 外（`scene-image.ts:15`）。
- SLIM-P04 未定单位（MB/MiB）与测量脚本；`release/.staging/local-arm64-iWacYS` 下有两个 app，须锁定 `mac-arm64/玄印写作.app`。SLIM-P03 依赖仓库外固定 sha256 的 PDF（`novel-import-pdf-package.test.ts:38-40`），缺失即失败。SLIM-W01 只是清单计算、无关于改动的断言，不能 RED（7z 本机可用）。
- 环境：默认 `node` 为 v20.20.2，无 `module.registerHooks`（`packaged-resource-probe.cjs:4` 需要），SLIM-P02/P03/P05 必须按 `.nvmrc`/engines 用 Node 24（v24.18.0 可用）。

## 5. 已核对且认为正确、可执行

- SLIM-U01（`packaging-config.test.ts:6-11` 已用 v26 `validateConfiguration`，无键集合断言，matcher 断言不受 `electronLanguages` 影响）、SLIM-U08（17 个文件全部存在）、SLIM-U10。
- SLIM-P01（框架 220 个 `.lproj`；应用自身 `en/zh_CN` 由 afterPack 创建，`package-desktop.mjs:47-49` 顺序正确；`verifyMacMenuLocalization` 已导出）、SLIM-P02（`pgliteClosed/queryResult/sharp.format/compilerWasmMagic` 与 `packaged-resource-probe.cjs:44` 一致；现清单两入口各含两个 postgresql specifier）、SLIM-P03（封存 201 项＋`LICENSE`/`CODE_OF_CONDUCT.md`；包内 pdfjs 顶层实测无 `README.md`；NI-PDF15 字段名与 `novel-import-pdf-package.test.ts:47-49` 一致）。
- SLIM-N01/N06/N07/N08（`benchmark-release.mjs:22-33` 已断言 packaged/sandbox/servers/零模型/退出码；OPT-P05 见 `packaged-worker.test.ts`）。
- 既有保障不被削弱：`packaged-resources.test.ts`（`removed` 空、`resolvedModules>20`、`files>500`）、`package-archive.test.ts`（ZIP 与 `manifest.files` 同源）、`packaging-113-review.test.ts`（只复制封存 pdfjs 文件）、`novel-import-pdf-package.test.ts`（3 项负例资源均为封存文件）均不依赖被删文件；文件级裁剪不进入 `verifyRuntimeDependencies` 的包级 `removed`。

## 6. 需要补充或改写的用例

补充：macos-trust 拆分口径（B1）、宿主/目标注入与原因记录（B2）、注入失败 loader 的 9 点错误映射（B3）、进程级 lsof＋产物静态断言（B4）、`query_compiler` 负例与「硬编码文件名已移除」断言、`benchmark-release.mjs` 导入不启动＋报告字段不变、封存清单哈希固定、§2.1/§2.5 回滚、§2.6 纳入与否、`package-static-*.json` 记录、两种 typecheck、SLIM-N05 未达标语义、SLIM-N04 驱动与基线对照。

改写：SLIM-U02（dependencies 断言）、SLIM-U03（`prunedFiles` 口径＋新夹具）、SLIM-U06（`===` 语义）、SLIM-U07（真实 esbuild 选项＋具名类型导入）、SLIM-U09（顺序与边界规则）、SLIM-U10（标为回归）、SLIM-P04（单位与脚本）、SLIM-P05（拆分）、SLIM-S01–S03（输入与工具）。

---

## 主代理核实与修订（2026-12-25）

| 审核项 | 核实结果 | 修订 |
|---|---|---|
| B1 打包用例口径 | 属实：`release/` 下确无两个固定损坏样本，macos-trust 会失败而非跳过 | SLIM-P05 拆成 (a) 排除 macos-trust 的子集零失败零跳过、(b) macos-trust 记未运行并断言新包未写入 `release/mac-arm64` |
| B2 注入点 | 属实：现有 `loadSharp` 无参、`verifyRuntimeDependencies` 单参；本机 `glibcVersionRuntime` 为 `undefined` | 方案 §2.4/§2.5 增加 `options={targetPlatform,hostLibc}` 与 `loadSharp(loader=…)`；SLIM-U05/U06 按此重写，含 `strictEqual(p1,p2)` 与宿主判定原因记录 |
| B3 结构断言不足 | 属实 | SLIM-U09 改为"最近外层 try 内、文本序在前、其间无嵌套函数/内层 try"，并用固定期望表替代"与改动前一致"；新增 SLIM-U09b 行为探针（子进程 + `--experimental-test-module-mocks`，已实测绝对 file URL 注入在 tsx 下可用），覆盖 7 个入口；`application-restore.ts` 两处只做结构断言 |
| B4 主进程缓存 | 属实：服务是同进程 worker 线程 | SLIM-N03 以 `lsof` 进程级判定为主、`_cache` 为辅，写明全新空根，并引用 SLIM-U07 的产物静态断言 |
| M1 夹具与断言 | 属实：既有 `fixture` 在创建 capability 时快照清单 | SLIM-U02/U03 改用新夹具 `slimmingFixture`，dependencies 断言改为 roots 推导，`prunedFiles` 口径改为"不含 `query_compiler*`" |
| M2 构建选项 | 属实 | SLIM-U07 改用与 `scripts/build-desktop.mjs` 相同的选项并断言真实 `dist` 产物与清单；补两种 typecheck |
| M3 图片驱动 | 属实：`acceptance-packaged-macos.mjs` 绑定旧包与冻结哈希 | SLIM-N04 新增 `scripts/verify-image-paths-packaged.mjs`，基线包与优化包各跑一次 |
| M4 覆盖缺口 | 属实 | 2.6 本轮不纳入（方案已改）；新增 SLIM-U11（封存清单哈希）、U12（基准脚本可导入与字段不变）、U13（不写死编译器文件名）、SLIM-P02 的 `package-static` 记录断言、SLIM-U01 回滚形态、SLIM-D 台账核对 |
| M5 内存验收线 | 属实：20 MB 属边界，且无未达标语义 | 方案 §4.2 与 SLIM-N05 改为成对差值中位数判定：总工作集 ≤ +2% 为不劣化，Browser ≤ −10 MiB 为达标，未达标记未达标 |
| 次要 5 条 | 属实 | 单位统一 MiB；SLIM-S 改为纯函数 + 夹具；SLIM-U01 用 `deepEqual`；SLIM-U10 标为回归；SLIM-P04 锁定路径并新增测量脚本；SLIM-W01 标为静态证据；全文写明 Node 24.18 |
