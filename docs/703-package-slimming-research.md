# 703 程序包瘦身调研（0.2.0）

日期：2026-12-25（Asia/Shanghai）。范围：当前独立桌面仓库；不修改上游 Web 目录、不改变已批准 UI、不改变任何业务流程。本轮目标：在不破坏功能、流程和逻辑的前提下，减小 2.0（0.2.0）release 程序包与安装包体积，并控制启动后的内存占用。

后续产物顺序：调研（本文）→ 方案及独立审核 → 用例及独立审核 → TDD 实施及独立代码审核 → 全量用例与真实包验证 → 总结。

## 1. 基线与测量方法

### 1.1 已发布包

`release/0.2.0/`（校验和见 `SHA256SUMS.txt`，本轮只读，未改动）：

| 文件 | 字节 |
|---|---:|
| `ShakeInk-0.2.0-linux-x86_64.AppImage` | 260,120,332 |
| `ShakeInk-0.2.0-mac-arm64.dmg` | 241,848,900 |
| `ShakeInk-0.2.0-mac-x64.dmg` | 251,122,675 |
| `ShakeInk-0.2.0-win-x64.exe` | 206,371,333 |

### 1.2 测量对象与口径

- **macOS arm64**：只读挂载 arm64 DMG，对 `玄印写作.app` 统计普通文件逻辑字节（`stat` 求和）与文件数；压缩体积用 `gzip -6` 串联同组文件估算，仅用于比较相对大小，不等同于 DMG/NSIS/squashfs 的实际压缩结果。
- **Windows / Linux**：用 7-Zip 读取 NSIS 内 `$PLUGINSDIR/app-64.7z` 与 AppImage（squashfs）文件清单和逻辑大小。未在目标系统上运行，也未解压全部内容。
- **启动内存**：`scripts/benchmark-release.mjs`（Playwright 驱动真实打包应用），`SHAKEINK_TEST_ROOT` 指向新建隔离空目录，账号控件 attached 记为 ready，ready 后 5 秒读取 `app.getAppMetrics()` 各进程 working set 求和，3 次取中位数；不强制 GC，不控制系统磁盘缓存。
- **口径限制**：工作集为进程相加，可能重复计入共享页；服务以 `node:worker_threads` 运行在主进程内（`desktop/main/index.ts:412`），其内存计入 Browser 进程；该数值不等于独占物理内存。

### 1.3 工作区与发布包的一致性

`dist/main/index.cjs`、`dist/service/index.cjs`、`dist/preload/index.cjs`、`dist/main/novel-import-pdf-worker.cjs`、`dist/runtime-dependencies.json` 与包内文件 SHA-256 全部一致；`prisma/empty-database.*` 与 `out/` 不同（构建期重新生成的空库模板与静态导出）。最新提交 `9a3ffe0`（2026-12-25 00:47），受跟踪源码无未提交改动，13 个未提交改动全部在 `tests/`。

## 2. 体积构成

### 2.1 macOS arm64 应用（逻辑字节 551.3 MB，gzip 估算 228.4 MB，4,493 个文件）

| 部分 | 逻辑字节 | gzip 估算 | 说明 |
|---|---:|---:|---|
| Electron Framework 二进制 | 192.2 MB | 81.8 MB | 运行时必需 |
| Electron Framework Resources | 72.8 MB | 30.5 MB | 220 个 `.lproj` 共 48.0 MB、`resources.pak` 12 MB、`icudtl.dat` 10 MB |
| `Resources/app/node_modules` | 174.3 MB | 62.4 MB | 见 2.2 |
| `Resources/app/out` | 56.7 MB | 36.7 MB | `_next` 27.7 MB、`fonts` 19.5 MB、`brand` 7.3 MB、`onboarding` 3.0 MB |
| `Resources/app/runtime-licenses` | 19.5 MB | 2.0 MB | 其中 Chromium 许可证 HTML 19.2 MB |
| `Resources/app/dist` | 8.8 MB | 2.0 MB | main 4.2 MB、service 5.0 MB |
| `Resources/app/prisma` | 4.4 MB | 4.1 MB | 空库模板 4.3 MB、迁移 288 KB |

### 2.2 macOS arm64 `node_modules` 主要包

| 包 | 逻辑/磁盘大小 | 用途 |
|---|---:|---|
| `@prisma/client` | 71.7 MB | 其中 `runtime/` 71.0 MB，20 个查询编译器 wasm-base64 文件占 70.0 MB |
| `@napi-rs/canvas-darwin-arm64` | 26.6 MB | PDF 导入页面渲染（Skia） |
| `@electric-sql/pglite` | 20.6 MB | 本地数据库（wasm 9.6 MB + data 6.0 MB） |
| `pdfjs-dist` | 15.4 MB | PDF 解析；封存清单 6.63 MB，未封存 8.78 MB |
| `@img/sharp-libvips-darwin-arm64` | 15.6 MB | sharp 的 libvips |
| `pdf-lib` | 7.4 MB | PDF 导出 |
| `ai` + `@ai-sdk/*` | 约 11.6 MB | 模型调用 |
| `zod` / `undici` | 5.2 MB / 1.8 MB | 校验 / HTTP 客户端 |

### 2.3 Windows x64（`app-64.7z` 清单，逻辑大小）

`玄印写作.exe` 234.8 MB；`locales/` 55 个 `.pak` 共 48.3 MB；`@prisma/client` 71.6 MB；`out` 56.7 MB；`@napi-rs/canvas-win32-x64-msvc` 36.6 MB（含 `icudtl.dat` 10.4 MB）；`dxcompiler.dll` 24.6 MB；`@electric-sql/pglite` 20.1 MB；`runtime-licenses` 19.9 MB；根目录 `LICENSES.chromium.html` 19.5 MB；`@img/sharp-win32-x64` 19.0 MB；`pdfjs-dist` 15.4 MB。

### 2.4 Linux x64（AppImage squashfs 清单，逻辑大小）

`shakeink` 217.9 MB；`@prisma/client` 71.6 MB；`out` 56.7 MB；`@napi-rs/canvas-linux-x64-gnu` 33.2 MB **与** `@napi-rs/canvas-linux-x64-musl` 29.6 MB；`@electric-sql/pglite` 20.1 MB；`runtime-licenses` 19.5 MB；根目录 `LICENSES.chromium.html` 19.2 MB；`@img/sharp-libvips-linuxmusl-x64` 16.2 MB **与** `@img/sharp-libvips-linux-x64` 15.9 MB；`pdfjs-dist` 15.4 MB；`locales/` 55 个 `.pak` 共 8.6 MB。

## 3. 可裁剪项与证据

### 3.1 Electron 语言包（mac 46.4 MB / Windows 约 47 MB / Linux 约 8.4 MB）

- **证据**：mac 框架 Resources 内 220 个 `.lproj` 目录，每个含 `locale.pak`；保留 `en`、`zh_CN`、`zh_TW` 共 1.67 MB，其余 217 个目录 46.36 MB（gzip 估算 11.76 MB）。electron-builder 26.15.3 的 `electronLanguages` 在 mac 同时清理 `Contents/Resources` 与框架 Resources 的 `.lproj`，在 Windows/Linux 清理 `locales/*.pak`（`node_modules/app-builder-lib/out/electron/ElectronFramework.js:60-101`）；匹配规则是"名称相等，或所列语言以该名称加 `-`/`_` 开头"，因此配置需同时给出 `zh_CN`/`zh-CN`、`en`/`en-US` 两种写法。
- **功能影响**：应用界面全部为中文；原生菜单项标签由命令目录写死为中文，`role` 只提供行为（`desktop/main/index.ts:1095-1104`）；应用自身的 `en.lproj`/`zh_CN.lproj`（`InfoPlist.strings`）在 afterPack 由 `scripts/macos-menu-localization.mjs` 创建，不受 builder 清理影响。受影响的是非中英系统上 Chromium 原生文案（如系统级对话框、拼写检查）回退为英文。
- **未验证**：未在本机模拟非中英系统语言下的实际回退表现；Windows/Linux 的 `.pak` 名称匹配只做了规则核对，未在目标系统运行。

### 3.2 Prisma 查询编译器（三个平台各 65.3 MB，gzip 估算 24.0 MB）

- **证据**：生成客户端只动态导入两个文件（`src/generated/prisma/internal/class.ts:47-56`）：`@prisma/client/runtime/query_compiler_fast_bg.postgresql.js` 与 `...postgresql.wasm-base64.js`；`dist/runtime-dependencies.json` 中 main 与 service 两个入口的 external 清单也只有这两个；`prisma/schema.prisma:10` 的 provider 为 `postgresql`；`scripts/packaged-resource-probe.cjs:29` 只加载 postgresql 编译器。包内 20 个 wasm-base64 文件（5 种数据库 × fast/small × js/mjs），保留 1 个（4.68 MB），其余 19 个共 65.33 MB（gzip 估算 23.97 MB）。
- **包内无其它引用**：`@prisma/client/runtime` 内除这些文件自身外没有任何代码引用 `wasm-base64` 或 `query_compiler`（grep 无命中），不存在运行时枚举目录的行为。
- **风险与约束**：保留集必须由构建期从生成客户端的 `compilerWasm` 导入推导，不能写死文件名；裁剪后必须由包内真实数据库查询验证（现有 `verifyPackagedDependencies` 会用包内 PGlite 做事务、查询与关闭）。

### 3.3 pdfjs-dist 未封存文件（8.78 MB）

- **证据**：`desktop/main/novel-import-pdf-resource-manifest.json` 封存 201 个文件（`package.json`、`legacy/build/pdf.mjs`、`legacy/build/pdf.worker.mjs`、`cmaps` 169、`standard_fonts` 16、`wasm` 13），共 6.63 MB；包内另有 8.78 MB 未封存：`build/` 4.77 MB、`legacy/build` 的 min/sandbox 变体 2.17 MB、`legacy/web/` 0.60 MB、`web/` 0.46 MB、`legacy/image_decoders/` 0.38 MB、`image_decoders/` 0.22 MB、两处 `web/images` 0.16 MB、`iccs/` 0.01 MB。
- **运行时只用封存部分**：引擎只导入 `pdfjs-dist/legacy/build/pdf.mjs`（`desktop/main/novel-import-pdf-engine.ts:26`），显式指定 `workerSrc`、`cMapUrl`、`standardFontDataUrl`、`wasmUrl`，并设置 `isImageDecoderSupported:false`；`legacy/build/pdf.mjs` 与 `pdf.worker.mjs` 内没有对 `image_decoders`、`iccs`、`web`、`.min.mjs` 的引用（grep 无命中）。
- **风险**：低。需在包内用真实 PDF 导入复核（现有 `tests/packaging/novel-import-pdf-package.test.ts`、`scripts/verify-novel-import-pdf-package.mjs`）。

### 3.4 Linux 重复原生库（45.8 MB）

- **证据**：AppImage 内同时存在 glibc 与 musl 两套 `@napi-rs/canvas-linux-x64`（33.2 MB + 29.6 MB）和 `@img/sharp-libvips`（15.9 MB + 16.2 MB）；sharp 0.34.5 的可选依赖还包含 musl 绑定包 `@img/sharp-linuxmusl-x64`（`node_modules/sharp/package.json` 的 `optionalDependencies`）。加载器按运行时 libc 选择其一（`node_modules/@napi-rs/canvas/js-binding.js:211-231`、`node_modules/sharp/lib/sharp.js:16-17,82`）。AppImage 依赖宿主 glibc（Electron 运行时要求 glibc），musl 变体在可运行环境中不可达。
- **`libc` 字段来源**：已发布包的元数据声明 `libc: ["musl"]`（[sharp-libvips-linuxmusl-x64](https://registry.npmjs.org/@img/sharp-libvips-linuxmusl-x64/latest)、[canvas-linux-x64-musl](https://registry.npmjs.org/@napi-rs/canvas-linux-x64-musl/latest)）；本仓库 `package-lock.json` 未记录该字段，但已安装包的 `package.json` 带有它，electron-builder 只剥离 `_` 前缀字段、`ignoredPackageMetadataProperties` 以及 `scripts`/`keywords`/`bugs`（`node_modules/app-builder-lib/out/fileTransformer.js:59-75`），`libc` 会保留到包内。
- **未验证**：未在 Linux 上运行；仅静态核对。

### 3.5 Windows / Linux 根目录重复的 Chromium 许可证（19.5 MB / 19.2 MB，压缩后约 2 MB）

- **证据**：Electron 发行版根目录自带 `LICENSES.chromium.html`（`node_modules/electron/dist/LICENSES.chromium.html`，20,111,209 字节），Windows/Linux 打包时复制到应用根；项目又把同一文件复制为 `runtime-licenses/Electron-Chromium-LICENSES.html`（`scripts/prepare-package-resources.mjs:52`）。macOS 包内没有根目录副本（应用与框架 Resources 均无），只有 `runtime-licenses` 一份，因此 macOS 不能删。
- **结论**：可作为可选项；删除根目录副本后仍有 `runtime-licenses` 内的同一份，许可信息不丢失。压缩后收益约 2 MB，优先级低。

### 3.6 不建议改动的部分

- Electron Framework 二进制、`resources.pak`、`icudtl.dat`、`libvk_swiftshader`、`ffmpeg`：运行时必需或风险高。
- `out/fonts` 19.5 MB：阅读器字体与 PDF 回退字体，属功能必需。
- `@napi-rs/canvas`、`sharp`、`@electric-sql/pglite`：运行时必需。
- Chromium 许可证 HTML：合规必需，且压缩后仅约 2 MB。
- 改为 asar：只减少文件数，不减体积，且会改变大量基于真实路径的校验，不做。
- 渲染层裁剪（Monaco 语言、Mermaid、PNG 重新压缩、KaTeX 冗余字体格式）：收益为 MB 级且改动渲染层，本轮不做。

## 4. 启动内存

### 4.1 基线（已发布 0.2.0 macOS arm64，3 次中位数）

| 指标 | 数值 |
|---|---:|
| ready | 2,334 ms |
| ready 后 5 秒总工作集 | 744,448 KiB |
| 启动已解析 JS | 5.26 MB |
| 长任务累计 | 234 ms |

进程构成（三次范围）：Browser 333–391 MB（含服务线程）、Tab 219–303 MB、GPU 86–94 MB、Utility 39–40 MB。原始报告见 `docs/evidence/package-slimming-20261225/00-released-app-benchmark.json`（本地，未提交）。

**环境敏感性（2026-12-25 复测）**：同一脚本在宿主机内存紧张时（16 GiB 物理内存、交换区已用 5.7 GB）按 ABBA 交替复测已发布包与本地基线包各 4 次，两侧都落在 1.14–1.18 GB，只有每批第一次启动偏低（0.80 GB）。绝对值随宿主机内存压力变化，跨会话比较无效；本轮内存对照只采用同一会话内成对交替的中位数，并同时记录交换区占用。

### 4.2 启动即加载的重模块

- **sharp** 在主线程与服务线程都在模块顶层导入，共 8 处：`desktop/main/image-generation.ts:3`、`desktop/main/preview-image.ts:3`、`desktop/main/avatar-assets.ts:5`、`desktop/service/workspace-assets.ts:5`、`desktop/handlers/chat/images.ts:2`、`desktop/service/chat-attachments.ts:2`、`desktop/service/database/application-restore.ts:7`、`src/lib/services/scene-image.ts:2`（最后一处由 service 入口打包）。
- **AI 栈与 HTTP 客户端**在服务线程启动即加载：`ai`、`@ai-sdk/{openai,anthropic,deepseek}`、`undici`（`dist/runtime-dependencies.json` 中 service 入口的 external 清单）；主线程也加载 `undici`、`zod`。
- **独立 Node 24 探针**（`docs/evidence/package-slimming-20261225/01-module-rss-probe.mjs`，单进程顺序加载，非产品指标）：sharp +16.0 MB、`ai` +22.2 MB、三家 `@ai-sdk` 合计 +4.6 MB、`undici` +12.6 MB、`zod` +6.9 MB、Prisma wasm 编译 +33.2 MB、`@napi-rs/canvas` +31.2 MB、`pdf-lib` +4.7 MB、`@electric-sql/pglite` 模块 +3.6 MB。

### 4.3 上一轮结论与本轮边界

docs/220–229 已完成依赖闭包裁剪、Monaco 延后、PGlite `shared_buffers=32MB` 与构建期空库模板；PGlite WASM 初始内存 128 MiB 是下限（64 MiB 触发 LinkError），内存门禁（至少降低 10%）当时未达标并收尾。本轮不重复这些工作。

可低风险实施的是 sharp 按需加载：服务是主进程内的 worker 线程（`desktop/main/index.ts:412`），主线程与服务线程各有独立模块缓存，因此各加载一份；AI SDK 与 `undici` 延后收益更大，但本机无模型，AI 流程无法端到端验证；Prisma wasm 编译与 PGlite 为启动必需。

### 4.4 本地基线包（源码未改动，`npm run package:dir`，未签名）

逻辑字节 551.1 MB、4,483 个文件；框架 220 个 `.lproj`、Prisma 20 个 wasm-base64。`dist/main/index.cjs`、`dist/service/index.cjs`、`dist/main/novel-import-pdf-worker.cjs`、`dist/runtime-dependencies.json` 与已发布包逐字节一致；只有重新生成的空库模板 `prisma/empty-database.tar.gz` 与 `out/index.html` 不同（`out` 文件数同为 424）。ready 2,306 ms，同会话工作集中位数 1,181,456 KiB。优化包将与这份基线做成对交替对照。

## 5. 预期收益（估算，未经实施验证）

| 平台 | 语言包 | Prisma 编译器 | pdfjs | 原生库变体 | 合计（逻辑字节） |
|---|---:|---:|---:|---:|---:|
| macOS arm64 | 46.4 MB | 65.3 MB | 8.8 MB | — | 120.5 MB（约 21.9%） |
| Windows x64 | 约 47.2 MB | 65.3 MB | 约 8.8 MB | — | 约 121.3 MB |
| Linux x64 | 约 8.4 MB | 65.3 MB | 约 8.8 MB | 45.8 MB | 约 128.3 MB |

macOS arm64 压缩估算减少约 38 MB（gzip 估算 228.4 MB 的约 17%）；Windows/Linux 未做压缩估算。实际安装包体积以实施后的真实构建为准。

## 6. 范围确认

1. **语言包**：仅保留简体中文与英文（用户 2026-12-25 确认）。macOS 保留 `zh_CN.lproj` 与 `en.lproj`；Windows/Linux 保留 `zh-CN.pak` 与 `en-US.pak`。
2. **内存**：只实施 sharp 按需加载（用户确认）；AI SDK 与 `undici` 本轮不动。
3. **验证范围**：用户先选本机虚拟机重新出包实测；经核实虚拟机现状（§7）后正在重新确认。

## 7. 本机虚拟机现状（2026-12-25 核实）

`.tools/accept-local-020/` 内两台虚拟机来自 0.2.0 发布验收，现状如下：

- **Ubuntu 22.04 x86_64**（QEMU TCG 软件模拟，2 核、2560 MiB，SSH 端口转发 53162）：`disk.qcow2` 引用的后端镜像路径仍是迁移前的 `release/.staging/accept-local-020/media/...`，该文件已不存在，`qemu-img check` 直接报无法打开；镜像本体在 `.tools/accept-local-020/media/`。需改写后端路径（元数据）才能启动。
- **Windows 11 Pro ARM64**（QEMU aarch64 + HVF，2 核、4096 MiB）：磁盘完好；启动参数为 `-nic none`（无网络），没有 SSH 或其它自动化通道；自动登录用户 Review；安装介质 `setup.fat` 已不在。
- **宿主机**：Apple M2 Pro、10 核、16 GiB 内存，测量时空闲约 1.4 GB、交换区已用 5.7 GB，磁盘剩余约 60 GB。

结论：Windows 虚拟机在本轮无法重新出包（缺网络、缺 x64 工具链、缺控制通道）；Linux 虚拟机可在修复后端路径后启动，但软件模拟下完整构建耗时很长且可能内存不足。

## 8. 证据与限制

- 原始测量：`docs/evidence/package-slimming-20261225/`（本地，未提交）。
- 未验证：Windows/Linux 上的运行时行为；非中英系统语言下 Chromium 原生文案的实际回退表现；Intel macOS 包；签名与公证（本轮不重新签名、不改动 `release/0.2.0/`）。
- 本地基线包位于 `release/.staging/local-arm64-iWacYS/`（未签名），原始日志见 `release/.analysis/baseline/`。
- 本轮如需本地重新打包，会重新生成被 `.gitignore` 忽略的构建产物（`dist/`、`out/`、`prisma/empty-database.*`、`runtime-licenses/`、`build/icon.*`）。
