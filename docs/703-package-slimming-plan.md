# 703 程序包瘦身方案

前置：[调研](703-package-slimming-research.md)。执行顺序：独立方案审核 → 用例及独立审核 → RED → 实施/GREEN → 独立代码审核 → 全量自动化与真实包验证 → 总结。

## 1. 目标与边界

**目标**：在不改变任何功能、流程和逻辑的前提下，减小 macOS、Windows、Linux 三个平台的程序包与安装包体积，并降低启动后的内存占用。

**用户已确认的范围**（2026-12-25）：

1. Electron 语言包仅保留简体中文与英文。
2. 内存只做 sharp 按需加载。
3. Windows/Linux 的验证方式见 §7（待确认）。

**本轮不做**：不改 UI 与业务逻辑；不动 Electron 二进制、字体、`@napi-rs/canvas`、`sharp`、`@electric-sql/pglite`、Chromium 许可证文本；不做 asar 化；不裁渲染层（Monaco、Mermaid、PNG、KaTeX 字体）；不延后 AI SDK 与 `undici`；不改 PGlite 参数、迁移、锁与持久化；不重新签名或公证；不改动 `release/0.2.0/` 内已发布产物；不向任何远端推送。

## 2. 变更清单

### 2.1 Electron 语言包

- **位置**：`electron-builder.config.cjs` 增加顶层 `electronLanguages: ['zh_CN', 'zh-CN', 'en', 'en-US']`。
- **规则**：electron-builder 26.15.3 在 mac 同时清理应用 `Contents/Resources` 与 `Electron Framework.framework/.../Resources` 的 `.lproj`，在 Windows/Linux 清理 `locales/*.pak`（`node_modules/app-builder-lib/out/electron/ElectronFramework.js:60-101`）。两种分隔符写法都要给出，才能在三个平台各自匹配。
- **结果**：mac 保留 `zh_CN.lproj`、`en.lproj`（约 1.1 MiB），删除其余 218 个目录（46.92 MiB）；Windows 保留 `zh-CN.pak`、`en-US.pak`；Linux 同理。
- **不受影响**：应用自带的 `en.lproj`/`zh_CN.lproj`（`InfoPlist.strings`）在 afterPack 由 `scripts/macos-menu-localization.mjs` 创建，builder 的清理发生在更早的 `beforeCopyExtraFiles`。
- **已知后果**：系统语言为繁体中文、日文等时，Chromium 原生文案回退到英文（应用自身界面与菜单标签是写死的中文，不受影响）。`--lang=zh-TW`、`--lang=ja` 启动不崩溃作为验收项；回退后的具体文案不作为通过依据。
- **回滚**：删除该配置项。

### 2.2 Prisma 查询编译器（包内文件级裁剪）

- **位置**：`scripts/runtime-dependencies.mjs` 的 `prunePackagedDependencies`。
- **规则**：从 `dist/runtime-dependencies.json` 各入口的 external 清单中收集形如 `@prisma/client/runtime/query_compiler_*` 的 specifier，作为保留集；`node_modules/@prisma/client/runtime/` 下其余 `query_compiler*` 文件（其它数据库、`small` 规格、`.mjs` 变体，以及未被引用的加载器）在既有"先完整验证、再删除"之后删除。保留集为空时不删除任何文件。
- **存在性校验**：保留集中每个 specifier 在包内解析出的文件必须是存在的非空普通文件，否则整步失败、不删除任何文件。现有校验在 `realpath` 阶段会因 ENOENT 拒绝这类清单（主代理实测：`Error ENOENT … realpath '…/runtime/missing.js'`），但没有明确信息；本规则在删除前显式检查并给出明确错误。
- **依据**：生成客户端只导入 `query_compiler_fast_bg.postgresql.js` 与 `...postgresql.wasm-base64.js`（`src/generated/prisma/internal/class.ts:47-56`）；清单来自 esbuild metafile，等于运行入口的真实引用。运行时没有任何代码枚举该目录。
- **结果**：包内 `query_compiler*` 共 40 个（20 个 wasm-base64 与 20 个 `.js`/`.mjs` 加载器）；保留 2 个（4.68 MiB），删除 38 个（65.46 MiB）。
- **校验**：`scripts/inspect-packaged-app.mjs` 中写死的 `query_compiler_fast_bg.postgresql.wasm-base64.js` 改为按清单推导，并断言包内不存在清单之外的 `query_compiler_*` 文件；`scripts/packaged-resource-probe.cjs` 同样按清单加载并做负例断言。包内真实 PGlite 查询（事务、查询、关闭）保持不变。
- **风险**：保留集由清单推导；清单引用了包内不存在的文件时由上一条存在性校验在删除前拒绝；清单与入口文件的对应关系由既有入口 SHA-256 校验保证。`prisma generate` 重新生成客户端后清单随之变化，无需改代码。
- **回滚**：删除新增的删除步骤。

### 2.3 pdfjs-dist 未封存文件（包内文件级裁剪）

- **位置**：同上。
- **规则**：保留 `desktop/main/novel-import-pdf-resource-manifest.json` 封存的 201 个文件，以及顶层 `LICENSE`、`README.md`、`CODE_OF_CONDUCT.md`（存在才保留，不要求存在；包内实际只有 `LICENSE` 与 `CODE_OF_CONDUCT.md`）；删除 `node_modules/pdfjs-dist/` 下其余文件（`build/`、`web/`、`legacy/web/`、`image_decoders/`、`legacy/image_decoders/`、`iccs/`、`legacy/build` 中的 min 与 sandbox 变体、`webpack.mjs` 等，约 8.8 MiB）。
- **不改动封存清单本身**：修改 `desktop/main/novel-import-pdf-resource-manifest.json` 会改变 `PDF_RESOURCE_PROFILE_HASH` 与封存校验，本轮不改。
- **依据**：引擎只导入 `pdfjs-dist/legacy/build/pdf.mjs`，显式指定 worker、cmaps、standard_fonts、wasm 目录，并设置 `isImageDecoderSupported:false`（`desktop/main/novel-import-pdf-engine.ts:26-29`）；两个 legacy 构建文件内没有对被删路径的引用。
- **删除前校验**：逐项核对封存清单中每个文件在包内存在且 SHA-256 一致，任一不符整步失败、不删除任何文件。现有裁剪路径只校验 `pdfjs-dist/package.json`，全量封存校验在裁剪之后的 `verifyProjectResources`（`scripts/inspect-packaged-app.mjs:56-58`），因此这条校验由本规则自己完成。
- **校验**：封存文件的 SHA-256 校验不变；新增"包内不存在未封存且不在保留名单的 pdfjs 文件"的断言；NI-PDF15（真实 178 页中文 PDF、渲染 3 页、负例资源 3 项）在裁剪后的包上重跑。
- **风险**：低。若将来引擎改为使用 `build/` 或图片解码器，封存清单会先变化，需同步更新保留规则（保留规则以清单为准，不写死路径）。
- **回滚**：删除新增的删除步骤。

### 2.4 Linux 重复原生库（包级裁剪）

- **位置**：`verifyRuntimeDependencies` 的可选依赖遍历。
- **规则**：目标平台为 Linux 且构建宿主确认为 glibc 时，安装包内 `package.json` 声明 `libc` 且不含 `glibc` 的可选依赖包不计入保留闭包，交给既有删除步骤移除。
- **目标与宿主的传入**：`verifyRuntimeDependencies(appRoot, options)` 与 `prunePackagedDependencies` 增加可选 `options = {targetPlatform, hostLibc}`，缺省取 `process.platform` 与 `detectHostLibc()`。`detectHostLibc()` 在非 Linux 返回 `not-applicable`；在 Linux 读 `process.report.getReport().header.glibcVersionRuntime`，取不到返回 `unknown`。只有 `targetPlatform === 'linux'` 且 `hostLibc === 'glibc'` 才允许过滤。
- **宿主门禁**：宿主不是 glibc（含无法判定，例如在 macOS 上调用）时不删任何变体包，并在返回值 `libc` 字段记录判定值与原因。删除前断言：每个声明了被过滤可选依赖的父包，至少仍保留一个 `os`/`cpu` 匹配且 `libc` 不排除 glibc 的变体包，否则整步失败且不删除。
- **依据**：AppImage 内同时存在 `@napi-rs/canvas-linux-x64-gnu`（33.2 MiB）与 `-musl`（29.6 MiB）、`@img/sharp-libvips-linux-x64`（15.9 MiB）与 `linuxmusl-x64`（16.2 MiB），另有 `@img/sharp-linuxmusl-x64` 绑定包；已发布包元数据声明 `libc: ["musl"]`（见调研 §3.4）；electron-builder 不会剥离 `libc` 字段；加载器按运行时 libc 选择其一；AppImage 依赖宿主 glibc。
- **结果**：Linux 包减少约 46.2 MiB。
- **风险**：只影响 Linux；mac 与 Windows 的包没有 `libc` 声明，不受影响。未在 Linux 上运行验证时如实标注。
- **回滚**：删除该过滤条件。

### 2.5 sharp 按需加载

- **位置**：新增 `desktop/shared/sharp.ts`；改动 8 个使用点：`desktop/main/image-generation.ts`、`desktop/main/preview-image.ts`、`desktop/main/avatar-assets.ts`、`desktop/service/workspace-assets.ts`、`desktop/handlers/chat/images.ts`、`desktop/service/chat-attachments.ts`、`desktop/service/database/application-restore.ts`、`src/lib/services/scene-image.ts`。
- **加载器**：`loadSharp(loader: () => Promise<Sharp> = () => import('sharp')): Promise<Sharp>`，缓存成功的 Promise（并发调用返回同一 Promise 对象）；加载失败时清空缓存并抛出，不缓存失败。8 个使用点一律以无参形式调用。
- **类型**：`image-generation.ts` 的 `sharp.Metadata` 与 `avatar-assets.ts` 的 `sharp.OutputInfo` 改为 `import type { Metadata, OutputInfo } from "sharp"` 并直接引用这两个名字；其余文件不再导入 sharp 的任何类型。
- **逐点插入规则**：`const sharp = await loadSharp()` 紧邻该文件第一个 `sharp(...)` 之前、且位于与该调用相同的 `try` 块内；组合声明必须拆开（例如 `const bytes = await readBoundedBytes(...); const sharp = await loadSharp(); const image = sharp(bytes, ...)`）；前置守卫（大小断言、`await guard()`、`readAttachment`、`assertSelection`）的相对顺序不变。

| 使用点 | 插入位置 | 加载失败时的结果 |
|---|---|---|
| `main/image-generation.ts:63-69` | `validateImage` 的 `try` 内首句 | `IMAGE_RESPONSE_INVALID`（同解码失败） |
| `main/preview-image.ts:49-52` `pixelDigest` | 函数内首个 `sharp(` 之前（调用方 `run()` 的 `try` 内） | `failed`（同解码失败） |
| `main/preview-image.ts:117` | `run()` 的 `try` 内、签名校验之后 | `failed`（同解码失败） |
| `main/avatar-assets.ts:170-178` | `try` 内首句、首个 `sharp(` 之前；`assertSelection` 仍在 `metadata()` 之后 | `INVALID_IMAGE`（同解码失败） |
| `service/workspace-assets.ts:44-49` | `saveImage` 的 `try` 内首句 | `图片类型或内容无效…`（同解码失败） |
| `handlers/chat/images.ts:44-57` | 循环的 `try` 内、`readAttachment` 之后 | `unavailable()`（同解码失败） |
| `service/chat-attachments.ts:29-46` | `try` 内首句 | `图片内容有误或像素过大`（同解码失败） |
| `service/database/application-restore.ts:120`、`:216` | `readBoundedBytes` 之后、`sharp(` 之前（该处无 `try`，与解码失败一样向上抛出） | 原始错误向上抛出（与解码失败同类） |
| `src/lib/services/scene-image.ts:16-22` | `decodeSceneImage` 的 `try` 内首句 | `ContentError("INVALID_IMAGE")`（同解码失败） |

- **不变**：所有 `sharp(...)` 调用参数、`metadata()/stats()/resize()/png()/timeout()` 链、错误映射、`assertSelection` 的相对顺序、像素与大小上限、`limitInputPixels` 与 `failOn` 全部保持原样。
- **打包影响**：esbuild 保持 external，`sharp` 在 `dist/runtime-dependencies.json` 中由 `require-call` 变为 `dynamic-import`，现有解析与校验支持该类型；包内文件集合不变。
- **已知后果**：首次图片处理多一次模块加载（独立探针约 16 MiB 常驻、加载数十毫秒）；sharp 原生库缺失时由"启动即失败"变为"首次图片处理失败并走原有错误映射"。
- **回滚**：恢复静态导入。

### 2.6 可选：Windows/Linux 根目录的 Chromium 许可证副本

- **位置**：`scripts/package-desktop.mjs` 的 afterPack（仅 Windows/Linux；`scripts/package-adhoc-macos.mjs` 只允许 macOS arm64，不涉及）。
- **规则**：当应用根目录存在 `LICENSES.chromium.html` 且与 `runtime-licenses/Electron-Chromium-LICENSES.html` SHA-256 相同时，删除根目录副本。macOS 包内没有根目录副本，不处理。
- **收益**：每包约 19.5 MB 未压缩、约 2 MB 压缩。合规文本仍在 `runtime-licenses/`，`THIRD_PARTY_NOTICES.md` 的指向不变。
- **状态**：本轮不纳入。收益约 2 MB 压缩，且只能在 Windows/Linux 出包时验证；列为后续候选。

## 3. 校验与报告的配套改动

1. `prunePackagedDependencies` 的返回值增加 `prunedFiles`（路径与字节数）和 `removedPackages`（含字节数），`package-static-*.json` 随之记录，便于复核删了什么。
2. `inspect-packaged-app.mjs`：生产依赖资源检查不再写死 Prisma 编译器文件名；增加三条负例断言（清单之外的 `query_compiler*`、保留集文件缺失、未封存且不在保留名单的 pdfjs 文件不得存在），由 `packaging-slimming.mjs` 的纯函数实现，放在 `verifyProjectResources` 中（Windows/Linux 同样生效），并受同名开关控制：开关关闭时对应负例降级为记录，不拒绝。规则状态可用环境变量 `SHAKEINK_SLIMMING_RULES`（JSON，只接受已知布尔键）覆盖，`verifyPackagedDependencies` 会把它传给探针子进程；验证历史包（含清单外编译器的旧产物）时先设 `{"queryCompilers":false,"pdfjsUnsealed":false}`。
3. `packaged-resource-probe.cjs`：按清单加载编译器并做同样的负例断言。
4. `tests/unit/packaging-config.test.ts`：增加 `electronLanguages` 断言。
5. `scripts/benchmark-release.mjs` 拆出并导出 `createReport(executable)`、`measurePackagedRun(executable, options)`、`summarizeReport(runs)`；导入该模块不再启动测量，命令行行为与既有报告字段不变（只增不改）。新增 `scripts/benchmark-release-paired.mjs`，在同一会话内对两个可执行文件做 ABBA 交替，输出每轮各进程与总工作集、ready、解析 JS、长任务、交换区占用，以及两侧中位数和成对差值。
6. 新增 `scripts/packaging-slimming.mjs`，集中声明三条裁剪规则开关（Prisma 编译器、pdfjs 未封存文件、非本机 libc 变体）与各自保留集推导函数；`runtime-dependencies.mjs` 只调用它们，便于逐条回滚与审核。
7. 与平台无关的静态核对（任意平台包都能执行）：`locales/` 只剩 `zh-CN.pak` 与 `en-US.pak`（mac 为 `en.lproj` 与 `zh_CN.lproj`）；不存在清单之外的 `query_compiler*`；保留集文件不缺失；不存在未封存且不在保留名单的 pdfjs 文件。
8. 现有 `verifyRuntimeDependencies`、`verifyProjectResources`、PDF 封存校验、数据库种子校验、Monaco worker 校验、架构校验全部保留。

## 4. 测量与验收

### 4.1 体积

- 对照对象：本地基线包（源码未改动，`release/.staging/local-arm64-iWacYS/mac-arm64/玄印写作.app`，其 `dist` 入口与已发布包逐字节一致）与优化后新包。
- 指标：普通文件逻辑字节、文件数、`gzip -6` 串联估算、`ditto -c -k` 同方法 ZIP；记录 SHA-256。单位统一为 MiB（1 MiB = 1,048,576 字节）。
- 验收线：macOS arm64 应用逻辑字节减少不少于 110 MiB（基线 551.14 MiB）。框架二进制不计入收益。Windows/Linux 只在能出包时给出同方法数字，否则标为未验证。

### 4.2 启动内存

- 方法：`scripts/benchmark-release-paired.mjs`，基线包与优化包在同一会话内 ABBA 交替，不少于 5 对（10 次启动），各自新隔离空目录；比较 ready、ready 后 5 秒各进程与总工作集的中位数、启动解析 JS、长任务；每轮记录交换区占用。
- 判定按成对差值（优化包 − 基线包）的中位数：
  - 不劣化：总工作集成对差值中位数不超过基线中位数的 +2%，且两侧都没有页面异常或启动失败；超过记为劣化。
  - 下降目标：Browser 进程（含服务线程）成对差值中位数不超过 −10 MiB 为达标；未达标如实记录为未达标，不改口径、不换时点、不用更晚时点替代。
  - 同时报告每对差值、四分位距与交换区占用。
- 说明：PGlite WASM 初始内存 128 MiB 是上一轮已确认的下限，本轮不触碰；内存收益只来自 sharp 不再随启动加载。

### 4.3 功能

- 自动化：完整 core（`tests/unit`、`tests/integration`）、完整 browser（`tests/browser`，逐文件独立进程）、完整 package（`tests/unit/packaging-config.test.ts`、`macos-release`、`macos-adhoc`、`tests/packaging/*`）与两种类型检查。既有失败与本轮无关的缺失夹具单独列出，不改断言、不跳过。
- 真实包（macOS arm64）：无参数启动与正常退出、重开；原生菜单可打开；`--lang=zh-TW`、`--lang=ja` 启动就绪且无页面异常；头像、预览图、对话附件、场景图四类真实图片处理（基线包与优化包各跑一次同断言）；真实 PDF 导入（NI-PDF15）；包内数据库写入、查询、关闭与新进程重开（OPT-P05）；沙箱开启、无 Node TCP 监听、零模型；`npm run typecheck` 与 `npm run typecheck:foundation` 通过。
- 不得为指标修改业务测试断言或跳过失败。

## 5. 回滚与风险

- 每项变更互相独立：语言包是配置项；Prisma、pdfjs、Linux 变体是 `scripts/packaging-slimming.mjs` 里的三条开关；sharp 是导入方式。任一项验证失败可单独关掉或撤回。
- 裁剪全部发生在本次构建的暂存输出内，先完成全部校验再删除；不触碰项目 `node_modules`、源码依赖声明和已发布目录。
- 风险最高的是 2.2 与 2.3（删包内文件），由清单与封存清单推导，并各有一条包内负例断言加真实运行验证。

## 6. 文档与台账

- 新增 `docs/703-package-slimming-*` 系列；`docs/requirements-traceability.json` 与 `docs/migration-map.json` 增加 `packageSlimming20261225Revision`；2.6 本轮不纳入，`THIRD_PARTY_NOTICES.md` 不变。
- 原始证据放 `docs/evidence/package-slimming-20261225/`（本地，不提交）。

## 7. 待确认：Windows/Linux 验证方式

用户先选择"本机虚拟机重新出包实测"；经[调研 §7 虚拟机现状](703-package-slimming-research.md)核实后正在重新确认。可选：

1. Linux 在本机虚拟机重新出包并实测（需改写磁盘后端路径，软件模拟下耗时很长），Windows 只做静态核对。
2. 两个平台都只做静态核对，本轮仅 macOS arm64 重新出包实测。
3. 授权 GitHub Actions 在免费标准托管机上构建并实测。
