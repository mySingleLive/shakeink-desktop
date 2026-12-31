# 703 程序包瘦身方案独立审核

审核方式：独立子代理（只读），2026-12-25。审核对象：`docs/703-package-slimming-plan.md` 初稿与 `docs/703-package-slimming-research.md`。以下为子代理返回的原文；主代理已逐条对照源码核实并据此修订方案（修订点见文末）。

---

我先读项目约定、调研文档与待审方案，再逐条对照源码与打包脚本核对。

## 1. 结论

**有条件通过**。2.1/2.2/2.3/2.6 的规则、数据来源与既有校验经源码与基线包实测核对成立；2.5 遗漏一个使用点、2.4 的数据来源未验证、§4.2 验收方法无法用现有脚本执行，须先补正再进入用例与实现。

## 2. 阻断项

**B1（2.5 遗漏第 8 个 sharp 使用点）**
- 问题：方案只列 7 个使用点，遗漏 `src/lib/services/scene-image.ts:2`（`import sharp from "sharp"`，用于 `decodeSceneImage`）。
- 证据：基线包 `dist/service/index.cjs` 有 5 处 `require("sharp")`，其中一处为 `init_scene_image = __esm({"src/lib/services/scene-image.ts"(){…import_sharp3 = __toESM(require("sharp"))…}})`；`dist/main/index.cjs` 的 6 处全部来自 desktop 三个文件。`docs/703-package-slimming-test-cases.md:42-43` 已断言"两入口产物不含 `require(\"sharp\")`"，按方案实施必然失败。
- 建议：变更清单改为 8 处，并把"两入口产物无 `require(\"sharp\")`"作为实现前置断言。

**B2（2.4 数据来源未验证且无宿主 libc 门禁）**
- 问题：`libc` 值无证据；未判定构建宿主 libc。
- 证据：本机 `node_modules` 无 `@napi-rs/canvas-linux-x64-musl`、`@img/sharp-libvips-linuxmusl-x64`、`@img/sharp-linuxmusl-x64`，`package-lock.json` 全文无 `"libc"` 字段；方案与调研均未给出 `libc:["musl"]` 来源。可行性本身成立：builder 只剥离 `_` 前缀、`ignoredPackageMetadataProperties`（`fileTransformer.js:59`）与 `scripts`/`keywords`/`bugs`（`:71,:73`），`libc` 会保留。
- 风险：在 musl 宿主构建时规则会删掉唯一可用变体，而可选依赖缺失不会让 `verifyRuntimeDependencies` 失败（`packageAt(...,optional=true)` 返回 null），无任何校验能拦住。
- 建议：先在 Linux 出包机核对包内 `package.json` 的 `libc` 并留证；实现时以宿主实际 libc 为门，删除前断言每个父包仍保留一个 glibc 变体。

## 3. 主要问题

**M1（§4.2 验收方法不可执行）** `scripts/benchmark-release.mjs:6` 每次只接受一个 `executable` 且 `args:[]` 固定；`:49` 的 `medians` 仅 `readyMs/workingSetKiB/scriptBytes/longTaskMs`，无按进程中位数、无交换区记录。方案要求的"同会话 ABBA ≥5 对、各进程中位数、记录交换区"需新增驱动或扩展脚本，方案未提。

**M2（2.5 插入点必须逐点规定）** `application-restore.ts:120`/`:216` 的 sharp 调用在 `const bytes=await readBoundedBytes(...),image=sharp(...)` 组合声明中且**不在 try 内**，其前有 `await guard()` 与 `avatar.size>10MB` 断言；`workspace-assets.ts:45` 在 try 内组合声明；`chat/images.ts:45` 在循环的 `try{…}catch{throw unavailable()}` 内；`preview-image.ts:117/143` 在 `run()` 的 try 内。建议统一"紧邻首个 `sharp(...)` 之前、前置守卫之后"插入并拆分组合声明，且加载失败必须落入原 catch，否则 `INVALID_IMAGE`/`unavailable()`/`failed` 映射改变。

**M3（2.5 类型导入风险）** `image-generation.ts:65` 用 `sharp.Metadata`、`avatar-assets.ts:168` 用 `sharp.OutputInfo`。需确认 `import type sharp from "sharp"` 在 `esModuleInterop`（tsconfig.json）下仍保留命名空间成员，否则改 `import type { Metadata, OutputInfo } from "sharp"`。

**M4（Linux 收益低估）** sharp 0.34.5 的 linux 可选依赖还含绑定包 `@img/sharp-linuxmusl-x64`（`node_modules/sharp/package.json`），调研 §2.4/§3.4 只列 libvips 两包，45.8 MB 很可能偏小，应按实际包集合重算。

## 4. 次要问题

- 2.6 把 `scripts/package-adhoc-macos.mjs` 列为位置之一，但 `assertAdhocHost` 仅允许 darwin/arm64，该分支永不执行；应只写 `package-desktop.mjs`。
- 2.3 保留名单含 `README.md`，但包内 pdfjs 顶层只有 `CODE_OF_CONDUCT.md`、`LICENSE`、`package.json`、`webpack.mjs`；必须实现为"存在则保留"，否则 `tests/unit/release-optimization.test.ts` 的 fixture（app 内只有 `node_modules/pdfjs-dist/package.json`）会失败。
- 2.2 表述不精确：包内 `query_compiler*` 共 40 个（20 wasm-base64 + 20 `.js`/`.mjs` 加载器），保留 2 个 4.68 MiB，删除 38 个共 65.46 MiB。
- 调研 §4.3"两处进程各一份"不准确：`benchmark-release.mjs:8` 注明 "main includes service worker"，服务是主进程内 worker。

## 5. 已核对且正确

- **2.1**：`ElectronFramework.js:58-97` 规则与方案一致；基线包框架 Resources 220 个 `.lproj`，按该配置仅保留 `en.lproj`(584,413B)+`zh_CN.lproj`(589,096B)，删除 218 个=46.92 MiB，无 `zh.lproj` 误留；应用自身 `Contents/Resources` 仅两个 `.lproj`（`macos-menu-localization.mjs:22` afterPack 创建），清理在 `platformPackager.js:223-229`→`ElectronFramework.js:56`，早于 `packager.js:240` 的 afterPack；`electronLanguages` 在 v26 schema（`scheme.json:9293`）；三个脚本均展开 `base`；`packaging-config.test.ts` 无键集合断言。
- **2.2**：两入口清单仅两个 postgresql specifier；`@prisma/client/runtime` 全目录除自身外零引用；`class.ts` 的 `importName` 只作 wasm 实例导入名（`client.js`：`{[r.importName]:i}`+`new WebAssembly.Instance`）；exports 为 `"./*":"./*"`，实测 `import.meta.resolve` 落到 `.js`，不会跳到将删的 `.mjs`；`verify-novel-import-pdf-package.mjs` 的三次准入断言都在删除前抛错。
- **2.3**：封存 201 个=6.63 MiB、未封存 8.78 MiB；两个 legacy 构建文件无相对导入、无 `image_decoders`/`iccs`/`web`/`.min.mjs` 引用（"sandbox" 命中均为 `dispatcheventinsandbox`）；pdfjs 无 exports 映射，实测解析到 `legacy/build/pdf.mjs`；`novel-import-pdf-resources.ts` 只校验封存哈希、不枚举目录。
- **2.4**：删除后重跑 `verifyRuntimeDependencies` 的 `removed` 仍为空，`inspect-packaged-app.mjs:88` 断言成立。
- **2.5 打包面**：现有产物保留真实 `import()`；`manifestFor` 允许 `dynamic-import`，`verifyRuntimeDependencies` 走 `import.meta.resolve`，sharp 无 exports（main 兜底）可解析；`externalDependencies()`（`inspect-packaged-app.mjs:62`）同时识别 `require`/`import`。
- **2.6**：mac 包内无根目录副本；`THIRD_PARTY_NOTICES.md:28` 只指向 `runtime-licenses/`；`verifyProjectResources` 只检查 appRoot。
- **口径**：基线实测 577,917,250 B（551.1 MiB、4,483 文件）；三项合计 121.16 MiB ≥ 110 MB；两份台账均为 `*Revision` 结构。

## 6. 需补充

1. §3 未提 `benchmark-release.mjs` 需扩展（per-process 中位数、交换区、ABBA 驱动）。
2. 未写"不得修改 `novel-import-pdf-resource-manifest.json`"（会改变 `PDF_RESOURCE_PROFILE_HASH` 与封存校验）。
3. 2.2/2.3/2.4 同处 `prunePackagedDependencies`/`verifyRuntimeDependencies`，"独立回滚"需显式开关。
4. 与 §7 验证方式无关的必需校验应单列：包内 `locales/` 只剩 `zh-CN.pak`/`en-US.pak`、无非清单 `query_compiler_*`、无未封存 pdfjs 文件——三项都可在任意平台用静态清单核对。

**VERDICT: PARTIAL**（B1/B2/M1 未解决前不得进入实现；其余项已验证）

---

## 主代理核实与修订（2026-12-25）

| 审核项 | 核实结果 | 方案修订 |
|---|---|---|
| B1 第 8 个使用点 | 属实：`src/lib/services/scene-image.ts:2` 由 service 入口打包 | §2.5 改为 8 处并补逐点插入表 |
| B2 `libc` 证据与门禁 | 属实；已发布包元数据声明 `libc: ["musl"]`，builder 保留该字段 | 调研 §3.4 补来源；方案 §2.4 增加宿主 glibc 门禁与"每个父包至少保留一个变体"断言 |
| M1 验收方法 | 属实：现有脚本单可执行文件、无分进程中位数与交换区 | 方案 §3.5 新增成对驱动 `scripts/benchmark-release-paired.mjs`，原脚本只增不改 |
| M2 插入点 | 属实：逐点上下文与审核描述一致 | 方案 §2.5 逐点表；用例新增结构断言 |
| M3 类型导入 | 属实：改用具名类型导入更稳妥 | 方案 §2.5 类型写法 |
| M4 Linux 收益 | 属实：另有 `@img/sharp-linuxmusl-x64` | 调研与方案改为约 46.2 MB |
| 次要 4 条 | 属实 | 方案 §2.6 只写 `package-desktop.mjs`；§2.3 改"存在才保留"；§2.2 改为 40 个文件、删除 38 个；调研 §4.3 改为"主线程与服务线程各一份" |
| 需补充 4 条 | 属实 | 方案 §3.5–3.7、§2.3"不改动封存清单"、§5 开关回滚 |
