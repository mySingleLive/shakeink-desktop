# 703 程序包瘦身测试用例

前置：[调研](703-package-slimming-research.md) → [方案](703-package-slimming-plan.md) → [方案独立审核](703-package-slimming-plan-review.md) → [用例独立审核第一轮](703-package-slimming-test-cases-review.md) → [用例独立审核第二轮](703-package-slimming-test-cases-review-2.md)。

规则：新增用例先于实现编写，实现前跑出 RED；既有断言不改、不放宽、不跳过。单位统一为 MiB（1 MiB = 1,048,576 字节）。

**运行环境**：全部用例使用 Node 24.18.0（`$HOME/.nvm/versions/node/v24.18.0/bin`）。系统默认 `node` 为 v20.20.2，缺少 `module.registerHooks`，打包相关用例在 v20 下无法运行。

**改动前基线**（`docs/evidence/package-slimming-20261225/core-before.tap`，源码未改动）：核心 7052 项，7050 通过、2 失败、0 取消/跳过/todo。既有失败：`tests/unit/renderer-prompts.test.ts` 的 RPM-12、`tests/unit/root-maintenance-main-review.test.ts` 的 M71-12。改动后必须仍是这两项失败，不得新增。

分组：SLIM-U 单元、SLIM-P 打包（真实构建产物）、SLIM-S 静态核对（纯函数 + 真实包）、SLIM-N 原生（真实打包应用）、SLIM-L Linux、SLIM-W Windows 静态证据、SLIM-D 文档、台账与回滚演练。

## 1. SLIM-U 单元用例

### SLIM-U01 语言包配置
- `electron-builder.config.cjs` 通过 app-builder-lib v26 `validateConfiguration`；`config.electronLanguages` 用 `assert.deepEqual` 恰为 `['zh_CN','zh-CN','en','en-US']`。
- 既有 matcher 断言（入口、离线资源、禁止文件）全部保持通过。
- 回滚形态：去掉 `electronLanguages` 的同一配置仍通过 `validateConfiguration`（该字段可选）。

### SLIM-U02 Prisma 编译器裁剪正例（新夹具）
- 新夹具 `slimmingFixture(options)`（不能复用既有 `fixture`，后者在 `createPruneSession` 时快照清单）。夹具必须满足的前置条件（模板见 `tests/unit/release-optimization.test.ts:12-42`）：
  - staging 是 `<project>/release/` 下的新建空目录，应用根 `<staging>/resources/app` 在其内；
  - `<project>/dist/runtime-dependencies.json` 与包内同名文件字节相同，清单含 6 个 `runtimeEntries` 且 sha256 与包内入口一致；
  - `<project>/desktop/main/novel-import-pdf-resource-manifest.json` 存在，其 `files['package.json']` 等于 `<project>/node_modules/pdfjs-dist/package.json` 的 SHA-256，包内 `node_modules/pdfjs-dist/package.json` 与项目文件字节相同。
- 用例 A（证明按清单推导、不是写死 postgresql）：清单 external 引用 `@prisma/client/runtime/query_compiler_small_bg.sqlite.js` 与 `...sqlite.wasm-base64.js`（`dynamic-import`）；`runtime/` 内同时放这两个文件、postgresql 的 fast/small 四个 wasm-base64、`query_compiler_fast_bg.postgresql.mjs`、`query_compiler_fast_bg.mysql.wasm-base64.js` 等，内容各不相同。裁剪后只剩被引用的两个文件；`prunedFiles` 列出其余 `query_compiler*` 路径与字节数。
- 用例 B（生产形态）：清单引用 postgresql fast 的 `.js` 与 `.wasm-base64.js`，结果同上。
- `package.json` 的 dependencies 等于按 roots 推导的结果（与既有 OPT-P01 行为一致），不新增也不丢失键。
- `verifyRuntimeDependencies` 再次通过且 `removed` 为空。
- `scripts/packaging-slimming.mjs` 中该规则开关关闭时：不删除任何 `query_compiler*`。

### SLIM-U03 Prisma 编译器裁剪负例
- 清单不含任何 `query_compiler*` → 不删除任何 `query_compiler*`；`prunedFiles` 中不含 `query_compiler*` 路径。
- 清单引用包内不存在的编译器 specifier → `prunePackagedDependencies` 拒绝，包内所有文件保持原样。现有校验会在 `realpath` 阶段以 ENOENT 拒绝（主代理实测），新规则的存在性校验给出明确错误；两者都必须在删除前发生。
- 同一 capability 第二次使用仍被拒绝（沿用既有 OPT-P03）。

### SLIM-U04 pdfjs 裁剪正例与负例
- 夹具 `node_modules/pdfjs-dist/` 含封存清单列出的文件（真实清单子集：`package.json`、`legacy/build/pdf.mjs`、`legacy/build/pdf.worker.mjs`、一个 cmap、一个 standard_font、一个 wasm）、`LICENSE`、`CODE_OF_CONDUCT.md`，以及未封存的 `build/pdf.mjs`、`web/pdf_viewer.mjs`、`legacy/build/pdf.min.mjs`、`image_decoders/pdf.image_decoders.mjs`、`iccs/x.icc`、`webpack.mjs`。封存文件的 SHA-256 按真实清单填写。
- 正例：裁剪后只剩封存文件与两个文本文件；封存文件字节不变；不要求 `README.md` 存在。
- 负例：删掉一个封存文件或改动其字节 → 新规则的删除前全量封存校验拒绝，未封存文件保持原样（现有裁剪路径只校验 `package.json`，全量校验在裁剪之后，因此这条由新规则保证）。
- 夹具只有 `node_modules/pdfjs-dist/package.json`（既有 `release-optimization.test.ts` 的形态）时裁剪不报错、不删除该文件。

### SLIM-U05 Linux libc 过滤、宿主门禁与注入
- 纯函数（`scripts/packaging-slimming.mjs`），入参显式 `{targetPlatform, hostLibc}`：
  - `{os:['linux'],cpu:['x64'],libc:['musl']}`：仅当 `targetPlatform==='linux' && hostLibc==='glibc'` 时不保留；`hostLibc` 为 `unknown`、`musl`、`not-applicable`，或目标为 `darwin`/`win32` 时保留。
  - `{libc:['glibc']}`、无 `libc`、`libc` 为空数组或非数组：一律保留。
- `detectHostLibc()`：在非 Linux 宿主返回 `not-applicable`；本机（macOS）实测 `process.report.getReport().header.glibcVersionRuntime` 为 `undefined`，断言返回值不是 `glibc`。
- 夹具集成：可选依赖 A（`libc:['musl']`）与 B（无 `libc`）并存时，注入 `{targetPlatform:'linux', hostLibc:'glibc'}` 后 A 被删除、B 保留，`removedPackages` 记录 A 的路径与字节；注入 `{targetPlatform:'linux', hostLibc:'unknown'}` 或 `{targetPlatform:'darwin'}` 时两者都保留，返回值的 `libc` 字段记录判定值与原因。
- 父包只声明一个 `libc:['musl']` 的可选依赖（过滤后无任何变体）→ 整步失败且不删除任何文件。

### SLIM-U06 sharp 加载器
- 默认加载路径解析到项目已安装的 sharp，`versions.sharp` 为锁定版本；能生成 2×3 PNG 并读回 `format==='png'`、`width===2`、`height===3`。
- 并发两次无参调用返回同一 Promise 对象（`assert.strictEqual(p1, p2)`）。
- 注入的加载器第一次抛错 → 本次调用拒绝；随后注入可用加载器再次调用成功（失败不缓存）。

### SLIM-U07 产物不再静态加载 sharp
- 用与 `scripts/build-desktop.mjs:12` 的 `common` 完全相同的选项打包（`bundle:true, platform:'node', target:'node24', format:'cjs', sourcemap:true, metafile:true, packages:'external', define, banner`；service 另加 `scripts/runtime-dependencies.mjs` 导出的 `bundleNextServer(process.cwd())` 插件；`write:false`）：
  - 两入口产物文本不含 `require("sharp")`，含 `import("sharp")`；
  - metafile 中 `sharp` 的 external kind 只有 `dynamic-import`。
- 构建完成后（`dist/` 存在时）对真实产物重复同一断言，并断言 `dist/runtime-dependencies.json` 中 `sharp` 的 kind 为 `dynamic-import`。
- 源码扫描用 TypeScript AST（兼容单双引号）：8 个使用点没有 `sharp` 的值导入（`import sharp from 'sharp'` 或 `import sharp from "sharp"`）；`image-generation.ts` 与 `avatar-assets.ts` 只有 `import type { Metadata, OutputInfo } from 'sharp'`，源码中不再出现 `sharp.Metadata`、`sharp.OutputInfo`。

### SLIM-U08 图片处理行为保持（既有用例回归）
- 下列既有文件全部通过，断言不变：`tests/unit/preview-image-ipc.test.ts`、`avatar-assets.test.ts`、`chat-attachments.test.ts`、`workspace-assets.test.ts`、`workspace-assets-review.test.ts`、`image-generation.test.ts`、`image-generation-80-review.test.ts`、`chat-image-model.test.ts`、`chat-image-reference.test.ts`、`profile-ipc.test.ts`、`onboarding-service.test.ts`、`application-metadata-writers.test.ts`、`application-metadata-99-review.test.ts`、`tests/integration/local-work-images.test.ts`、`local-work-images-review.test.ts`、`local-image-generation.test.ts`、`import-image-queue.test.ts`。
- `npm run typecheck` 与 `npm run typecheck:foundation` 退出 0。

### SLIM-U09 插入点结构断言
用 TypeScript 编译器 API 解析 8 个文件，对每个 `sharp(...)` 调用（当前共 12 处）：
- 在包含该调用的最近语句块（Block）内，必须存在文本序在前的 `loadSharp()` 调用，且两者之间没有函数声明、箭头函数、类声明或内层 `try` 语句。
- 若该调用位于带 `catch` 的 `try` 块内，上一条已保证 `loadSharp()` 在同一 `try` 块内，加载失败落入同一 `catch`。
- 外层只有 `try/finally`（无 `catch`）的调用（`application-restore.ts` 两处，`finally` 只关闭引擎）与没有外层 `try` 的调用（`preview-image.ts` 的 `pixelDigest`）：同样按最近语句块规则判断；`application-restore.ts` 另需与 `readBoundedBytes` 拆成独立声明。这两类位置的加载失败与解码失败一样向上抛出，或落入调用方的 `catch`。
- 每个使用点的前置守卫按固定期望表仍位于 `loadSharp()` 之前（期望表写在测试里，不与 git HEAD 比较）：

| 使用点 | 期望顺序（`loadSharp` 之前的部分） | 外层无 `catch` 时的去向 |
|---|---|---|
| `main/image-generation.ts` | 长度与 base64 校验 → `try` → `loadSharp` | — |
| `main/preview-image.ts` `pixelDigest` | 函数入口 → `loadSharp` | 落入调用方：`matches()`（catch → `false`）、`run()`（catch → `"failed"`） |
| `main/preview-image.ts` `run` | `host.assertActive` → 入参解析 → 签名校验 → `loadSharp` | — |
| `main/avatar-assets.ts` | `assertSelection` → 读取 → 大小与签名校验 → `try` → `loadSharp` | — |
| `service/workspace-assets.ts` `saveImage` | 长度校验 → `Buffer.from` → `try` → `loadSharp` | — |
| `handlers/chat/images.ts` | 引用校验 → `readAttachment` → `loadSharp` | — |
| `service/chat-attachments.ts` | `rasterFormat` 校验 → `try` → `loadSharp` | — |
| `service/database/application-restore.ts` | `await guard()` → 大小断言 → `readBoundedBytes` → `loadSharp` | `finally` 关闭引擎后向上抛出 |
| `src/lib/services/scene-image.ts` | 长度校验 → `try` → `loadSharp` | — |

### SLIM-U09b 加载失败与解码失败的映射一致（行为）
- 父测试为每个入口启动子进程：`node --experimental-test-module-mocks --import tsx tests/fixtures/sharp-load-failure-probe.ts <入口> <模式>`。子进程先 `mock.module(<desktop/shared/sharp.ts 的绝对 file URL>, {exports:{loadSharp}})`（Node 24.18 已弃用 `namedExports`），再动态导入使用点模块并调用入口。被 mock 的加载器模块运行时只导出 `loadSharp`。
- 三种模式：A `loadSharp` 拒绝（`new Error('SHARP_LOAD_FAILED')`）；B `loadSharp` 解析为"调用即抛错"的函数（模拟解码失败）；C 正向对照，`loadSharp` 解析为真实 sharp。
- mock 的 `loadSharp` 内部计数；每个入口在三种模式下都必须断言计数 ≥ 1，证明 mock 生效（也覆盖 `@desktop/…` 别名导入的拦截）。
- 断言：A 与 B 得到的错误 `name`、`code`、`message`、`status` 完全相同，且等于期望映射；C 成功并返回期望结果（证明 A/B 的错误来自加载器而不是更早的校验）：

| 入口 | A/B 期望映射 | C 期望结果 |
|---|---|---|
| `generateMainImage`（复用 `tests/unit/image-generation.test.ts` 的 gateway 夹具） | `IMAGE_RESPONSE_INVALID` | 返回与夹具 PNG 相同的字节 |
| `PreviewImageActions.run`（copy 动作并传 `copyId`，覆盖首个 `sharp(` 与 `pixelDigest`） | `"failed"` | `"copied"` |
| `PreviewImageActions.matches(copyId, host)`（先完成一次成功的 `run(copy)` 使 `copied` 成立，否则会在调用 sharp 前提前返回 `false`；计数断言防止空过） | `false` | `true` |
| `AvatarAssetService.stageSelected` | `AvatarAssetError` `INVALID_IMAGE` | 返回草稿结果 |
| `WorkspaceAssets.save` | `图片类型或内容无效，请选择可解码的PNG、JPEG、WebP、GIF` | 返回 `{id,filename,mime}` |
| `WorkspaceAssets.importChatImage`（`{inbox:true}`） | `图片内容有误或像素过大`（先经 `normalizeChatAttachment`） | 返回 `{id,filename,mime}` |
| `loadChatImages`（复用 `tests/unit/chat-image-model.test.ts` 的数据库与资产夹具） | 与解码失败相同的 `unavailable()` 错误 | 返回 1 个 `FilePart` |
| `normalizeChatAttachment` | `图片内容有误或像素过大` | 返回缓冲区 |
| `decodeSceneImage` | `ContentError` `INVALID_IMAGE`、`status===400` | 返回 `{extension,mime}` |

- `application-restore.ts` 两处需要 PGlite 引擎与备份目录，不做行为探针，只由 SLIM-U09 的结构断言覆盖（该处外层是 `try/finally`，无 `catch`，加载失败与解码失败同样向上抛出）。
- 每个入口在独立子进程运行；探针必须先 mock 再导入。

### SLIM-U10 `decodeSceneImage` 回归
- 直接导入 `src/lib/services/scene-image` 的 `decodeSceneImage`：PNG、JPEG、WebP、GIF 各一张真实图片返回正确 `extension` 与 `mime`；非图片字节、声明 MIME 与内容不一致、超 10 MB 的缓冲区均抛 `ContentError`（`code==='INVALID_IMAGE'`、`status===400`）。本项是回归，不要求 RED。

### SLIM-U11 封存清单不得修改
- `desktop/main/novel-import-pdf-resource-manifest.json` 的 SHA-256 恒为 `0ce6cbdc0f9aaf5e4d42e2baf52c426ec24623c78780876a04f8cbdb811c9e04`。

### SLIM-U12 基准脚本可导入且报告字段不变
- 在子进程中 `import('../../scripts/benchmark-release.mjs')`：不启动 Electron、不创建文件、正常返回，并导出 `createReport`、`measurePackagedRun`、`summarizeReport`。
- 字段以改动前真实报告为 golden：提交内保存一份只含键结构的快照 `tests/fixtures/benchmark-report-keys.json`（取自 `docs/evidence/package-slimming-20261225/00-released-app-benchmark.json` 的顶层键、`medians` 键与单轮键）。
- 用合成输入断言（不启动应用）：`createReport(executable)` 的实际键集合包含 golden 顶层键 `scope/executable/platform/arch/node/runs`；`summarizeReport(runs)` 返回对象的键包含 `medians`，且 `medians` 的键包含 `readyMs/workingSetKiB/scriptBytes/longTaskMs`；合成单轮对象不抛错且中位数为数值。
- 不得删除或改名既有键；新增键允许（断言是"包含"，不是"恰为"）。

### SLIM-U13 不再写死编译器文件名
- 源码扫描：`scripts/inspect-packaged-app.mjs` 与 `scripts/packaged-resource-probe.cjs` 中不出现字面量 `query_compiler_fast_bg.postgresql.wasm-base64.js`（现分别位于 `inspect-packaged-app.mjs:100`、`packaged-resource-probe.cjs:29`）。
- 行为由 SLIM-U02 用例 A（非 postgresql 编译器）证明。

### 补充用例（独立代码审核后，2026-12-25）

- SLIM-U05 嵌套：可选依赖的 musl 变体安装在 `node_modules/<父包>/node_modules/` 下时，`skipped` 记录该路径且裁剪后被删除，`removedPackages` 不重复。
- SLIM-U05 环境变量：子进程设置 `SHAKEINK_SLIMMING_RULES='{"queryCompilers":false,"unknown":1}'` 时，`slimmingRules()` 为 `{queryCompilers:false, pdfjsUnsealed:true, foreignLibc:true}`（未知键忽略）。
- SLIM-S 保留集为空：清单不含任何编译器时，`unexpectedCompilerFiles` 返回空（与裁剪不删除一致）。
- SLIM-U06 冷缓存：独立子进程中对冷模块连续两次 `loadSharp()` 返回同一 Promise；另一个独立子进程中失败加载后再次加载成功。
- 历史包验包：设置 `SHAKEINK_SLIMMING_RULES='{"queryCompilers":false,"pdfjsUnsealed":false}'` 后，含清单外编译器的旧包可继续通过验包与探针。

## 2. SLIM-P 打包用例（真实构建产物）

### SLIM-P01 语言包实际结果
- 新构建的 mac 包中，`Electron Framework.framework/Versions/A/Resources` 下 `.lproj` 目录集合恰为 `{en.lproj, zh_CN.lproj}`；`zh_TW.lproj`、`ja.lproj`、`en_GB.lproj` 等不存在。当前 Electron 发行版没有 `zh.lproj`；若将来出现，按 builder 规则（所列语言以 `zh_` 开头）会被保留，届时本断言同步更新。
- 应用 `Contents/Resources` 下 `en.lproj` 与 `zh_CN.lproj` 的 `InfoPlist.strings` 通过 `verifyMacMenuLocalization`。

### SLIM-P02 Prisma 实际结果
- 包内 `node_modules/@prisma/client/runtime/` 的 `query_compiler*` 文件集合等于清单推导集合（2 个）。
- `verifyPackagedDependencies` 通过：`pgliteClosed===true`、`queryResult===42`、`sharp.format==='png'`、`compilerWasmMagic==='0061736d'`。
- `inspectPackagedApp` 通过且 `runtimeDependencies.removed` 为空。
- afterPack 写出的 `package-static-darwin-arm64.json` 中 `runtimeDependencies.prunedFiles`（路径与字节）与 `removedPackages` 非空且与包内实际一致。

### SLIM-P03 pdfjs 实际结果
- 包内 `node_modules/pdfjs-dist/` 文件集合等于封存清单加 `LICENSE`、`CODE_OF_CONDUCT.md`。
- NI-PDF15（`SHAKEINK_PDF_PACKAGE_ROOT` 指向 `scripts/verify-novel-import-pdf-package.mjs` 生成的隔离包）通过：`renderedPages===3`、`inspectedPages===178`、`sourceDecodedCharacters===269`、`negativeResources===3`、`systemFonts===false`、`network===false`。该用例读取仓库外一份固定 SHA-256 的真实 PDF，缺失时记为未运行。

### SLIM-P04 体积
- 新增 `scripts/measure-package-size.mjs <app 路径>`，输出逻辑字节、文件数、`gzip -6` 估算、`ditto -c -k` ZIP 字节与 SHA-256。
- 对照对象固定为 `release/.staging/local-arm64-iWacYS/mac-arm64/玄印写作.app` 与优化后新包。
- 验收线：逻辑字节减少不少于 110 MiB（基线 551.14 MiB；可删项实测合计约 121.1 MiB）。

### SLIM-P05 打包用例（拆分口径）
- (a) 除 `tests/packaging/macos-trust.test.ts` 外的全部打包用例（`tests/unit/packaging-config.test.ts`、`tests/unit/macos-release.test.ts`、`tests/unit/macos-adhoc.test.ts`、`tests/packaging/*.test.ts` 去掉 macos-trust）：零失败、零取消、零跳过。运行前设置：
  - `SHAKEINK_TEST_PACKAGE_APP` 指向新包；
  - `SHAKEINK_TEST_PACKAGE_ZIP` 指向从同一个应用派生的 ZIP：`ditto -c -k --keepParent --norsrc --noextattr --noqtn --noacl <应用> <zip>`（基线包有 5474 条 `com.apple.provenance` 扩展属性，本机 `xattr -cr` 无法移除，默认参数会生成 `._`/`__MACOSX/` 条目，破坏 `package-archive.test.ts` 的路径前缀与文件表断言）；使用前自检 ZIP 内没有 `__MACOSX/` 与 `._` 条目（`scripts/measure-package-size.mjs --zip` 会输出 `cleanEntries`）。本地 `--dir` 打包不产出 ZIP，签名发布模式才有；本轮不使用签名发布；
  - `SHAKEINK_PDF_PACKAGE_ROOT` 指向 `scripts/verify-novel-import-pdf-package.mjs` 生成的隔离包。
- (b) `tests/packaging/macos-trust.test.ts` 依赖 `release/mac-arm64/玄印写作.app` 与 `release/ShakeInk-0.1.0-alpha-mac-arm64.dmg` 两个固定损坏样本；当前工作区缺失。记录为"未运行"，附缺失证据（`ls release` 输出）；并断言新包没有写入 `release/mac-arm64`（写入会破坏 MACREL-11 的固定 SHA-256）。

### SLIM-P06 规则开关回滚
- 三条开关（Prisma、pdfjs、libc）逐条关闭后各裁剪一次：对应文件或包保持原样，其余规则仍生效。校验侧的同名负例断言随开关联动：开关关闭时对应负例降级为记录（`verifyProjectResources` 不拒绝），因此 `inspectPackagedApp` 仍通过；开关开启时负例必须拒绝（SLIM-P07）。

### SLIM-P07 变异包负例
- 在新包应用根的临时副本上分别制造三种变异，`verifyProjectResources` 必须拒绝：
  1. 多出一个清单之外的 `query_compiler_fast_bg.mysql.wasm-base64.js`；
  2. 多出一个未封存的 pdfjs 文件 `build/pdf.mjs`；
  3. 删掉保留集中的 `query_compiler_fast_bg.postgresql.wasm-base64.js`（由 `missingCompilerFiles(names, manifest)` 判定）。
- 三条负例断言由 `scripts/packaging-slimming.mjs` 的纯函数实现，并在 `verifyProjectResources` 中调用（因此 Windows/Linux 的包检查同样生效）；受同名开关控制（见 SLIM-P06）。

## 3. SLIM-S 静态核对（纯函数 + 真实包）

- `scripts/packaging-slimming.mjs` 导出平台无关纯函数：`unexpectedLocaleFiles(names, {platform})`、`unexpectedCompilerFiles(names, manifest)`、`missingCompilerFiles(names, manifest)`、`unexpectedPdfjsFiles(names, manifest)`，各有用例夹具覆盖正反例。
- SLIM-S01–S03 在真实包上复用同一函数：mac 框架 Resources 下 `.lproj` 只有 `en.lproj` 与 `zh_CN.lproj`（Windows/Linux 为 `locales/` 只有 `zh-CN.pak` 与 `en-US.pak`）；不存在清单之外的 `query_compiler*`；不存在未封存且不在保留名单的 pdfjs 文件。

## 4. SLIM-N 原生用例（真实打包应用，macOS arm64）

### SLIM-N01 启动、退出与重开
- 无参数启动，账号控件就绪；`app.isPackaged===true`；渲染沙箱开启；无 Node TCP 监听；零模型；正常退出码 0；重开后同一隔离目录可再次就绪。

### SLIM-N02 语言回退
- 以 `--lang=zh-TW` 与 `--lang=ja` 各启动一次：账号控件就绪、无页面异常、正常退出。回退后的具体文案不作通过依据。

### SLIM-N03 sharp 未在启动加载
- 前提：全新空 `SHAKEINK_TEST_ROOT`，启动期间不触发任何图片处理。
- ready 时 `lsof -p <主进程 pid>` 输出不含 `libvips` 与 `sharp-darwin-arm64.node`（进程级判定，覆盖主线程与服务线程）；主进程 `process.getBuiltinModule('module')._cache` 不含 `node_modules/sharp/` 路径（辅助判定）。
- 执行一次真实图片处理后，两处都出现。
- 静态前提：两入口产物无 `require("sharp")`、含 `import("sharp")`（SLIM-U07）。

### SLIM-N04 真实图片处理（基线包与优化包各一次）
- 新增 `scripts/verify-image-paths-packaged.mjs <可执行路径>`，把 `scripts/smoke-work-images.mjs`（作品封面、场景图上传、预览弹窗、关窗重开）与 `scripts/verify-character-panel.mjs` 的 `--image-paste`/`--image-preview` 模式（对话附件粘贴、预览复制与另存）改为打包可执行路径 + 隔离根 + 零模型，并新增头像路径的驱动，覆盖四条路径：
  1. 作品封面与场景图上传（`workspace-assets`、`scene-image`）；
  2. 图片预览弹窗的复制与另存（`preview-image`）；
  3. 设置页头像（`avatar-assets`）：在主进程用 `app.evaluate` 把 `dialog.showOpenDialog` 临时替换为返回预置图片路径的函数（基线包实测该属性可写），渲染层调用 `window.desktop.chooseAvatar(sessionId, null)`，断言返回草稿的 `draftId`、`previewDataUrl`（PNG）、宽高与字节数；结束后恢复原函数。`avatar-assets` 只由 `desktop:avatar-choose` IPC 与单测调用，界面脚本不会走到它，因此这条必须单独驱动；
  4. 对话输入框粘贴图片附件（`chat-attachments`、`chat/images`）。
- 两侧断言相同：上传后取回的字节与原文件一致、缩略图尺寸、裁剪区域、错误提示文案；`errors` 为空；正常退出。

### SLIM-N05 启动内存
- `scripts/benchmark-release-paired.mjs <基线可执行路径> <优化可执行路径> <输出> <对数>`：同会话 ABBA 交替，不少于 5 对（10 次启动），各自新隔离空目录。
- 判定（成对差值 = 优化包 − 基线包，取中位数）：
  - 不劣化：总工作集成对差值中位数 ≤ 基线中位数的 +2%，且两侧都没有页面异常或启动失败；超过记为劣化。
  - 下降目标：Browser 进程成对差值中位数 ≤ −10 MiB 为达标；未达标记为未达标，不得记为通过，不改口径、不换时点。
- 报告每对差值、四分位距、各进程原始值与交换区占用。

### SLIM-N06 数据库
- OPT-P05（`tests/packaging/packaged-worker.test.ts`）在优化包上通过：写入、拒绝变更后内容保留、关闭、新进程重开。

### SLIM-N07 离线
- 渲染器上下文离线后，本地读取与写入仍可用，无 HTTP 请求、无页面异常。

### SLIM-N08 既有原生回归
- `npm run test:electron`（`tests/electron/*.test.ts`）在改动后的源码上通过，断言不变。

## 5. SLIM-L Linux 用例（仅在能出包时执行）

- SLIM-L01：Linux 包内不存在 `libc` 声明为 musl 的可选依赖包；glibc 变体存在且二进制为 x86-64 ELF；`removedPackages` 记录被删包与字节数。
- SLIM-L02：AppImage 在目标系统启动、工作台就绪、正常退出（无参数启动、自动化启动、重开各一次）。
- 无法出包时记录为未验证，不以静态核对替代。

## 6. SLIM-W Windows 静态证据（不重新出包时）

- SLIM-W01：用现有 `release/0.2.0/ShakeInk-0.2.0-win-x64.exe` 的文件清单（7z）计算：按方案规则将删除的 `locales/*.pak`（保留 `zh-CN.pak`、`en-US.pak`）与 `query_compiler*` 文件集合及逻辑字节数。这是证据计算，不是 RED 用例；标注为静态核对，未在 Windows 上运行。

## 7. SLIM-D 文档、台账与回滚演练（人工核对）

- `docs/requirements-traceability.json` 与 `docs/migration-map.json` 仍是合法 JSON，并各含 `packageSlimming20261225Revision` 键。
- `THIRD_PARTY_NOTICES.md` 未改动（2.6 本轮不纳入）。
- `docs/703-package-slimming-*` 系列齐全，`docs/evidence/package-slimming-20261225/` 不进入提交。
- 回滚演练：临时关闭三条开关并把 8 个使用点恢复为静态导入后，`npm run build`、两种 typecheck 与打包用例仍通过；演练后恢复本轮实现。该演练记录在验证文档，不作为自动化用例。
