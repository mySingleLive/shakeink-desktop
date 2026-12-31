# 703 测试用例独立审核（第二轮）

审核方式：独立子代理（只读），2026-12-25。审核对象：`docs/703-package-slimming-test-cases.md` 第三版。以下为子代理返回的原文；主代理核实与修订见文末。

---

我先读取根目录 AGENTS.md 与四份 703 文档，建立第一轮问题清单和第三版用例的对照基线，然后再逐条到源码核实。

# 703 用例复审（第三版）

## 1 结论
**不通过**（均为文档级修订，无需改源码）。只读核对：未改/建/删文件、未构建打包、未启动应用、未联网；仅读源码与 `release/.staging`、`release/.analysis`，另跑 1 条不落盘 Node 内存探针。

## 2 第一轮逐条
- B1 已解决：P05 拆分与 `macos-trust.test.ts:14,30`（仅平台 skip，样本缺失即失败）相符。
- B2 已解决：方案 §2.4/§2.5 签名与 U05/U06 一致；本机实测 `glibcVersionRuntime` 为 `undefined`。
- B3 部分解决：见 N1、N2、M-d。
- B4 已解决：N03 以 `lsof -p` 进程级为主、`_cache` 为辅，写明全新空根并引 U07。
- M1/M2/M3/M5 已解决（M3 的脚本误引见 M-e）。
- M4 部分解决：2.6 不纳入、U11/U12/U13/P02/SLIM-D 已补；§3.2/§3.3 负例"会拒绝"与 §2.5 回滚仍无用例。
- 次要 1–5 全部已解决。

## 3 新问题
**阻断**
- N1 U09 规则对 `pixelDigest` 无解：`preview-image.ts:49-50` 的 `sharp(` 无外层 try，用例只把 `application-restore.ts` 列为无 try 例外 → 正确实现也判失败。修：把 `pixelDigest` 列入无 try 分支（调用方 `matches():85-97`、`run():108-151`）。
- N2 U09b `importChatImage` 期望错：`workspace-assets.ts:38` 先调 `normalizeChatAttachment`，其 catch 抛「图片内容有误或像素过大」（`chat-attachments.ts:46-47`），`saveImage` 文案（`:48`）不可达。修：入口改 `save()`（`:33`）或改期望文案。

**主要**
- M-a 方案 §2.2「清单错误会被现有哈希校验拒绝」不成立，U03 负例无支撑：`dynamic-import` 只走 `import.meta.resolve`（`runtime-dependencies.mjs`），不校验文件存在；基线两个 postgresql specifier 正是 `dynamic-import`。修：写明「保留集每个 specifier 解析文件须存在，否则整步失败」。
- M-b U04 负例「现有封存校验在删除前拒绝」不成立：裁剪路径只校验 `files['package.json']`，201 项全量校验在 `inspect-packaged-app.mjs:56-58`（裁剪之后）。修：要求新规则删除前逐项校验，或负例移到 inspect 层。
- M-c U07 扫描串 `import sharp from "sharp"` 漏单引号的 `application-restore.ts:7` → 空过。修：AST 或兼容两种引号。
- M-d U09b 空过风险：`IMAGE_RESPONSE_INVALID`／`"failed"` 在到 sharp 前已有同值路径（`image-generation.ts:58-64`；`preview-image.ts:110-116`）；覆盖 `pixelDigest` 须传 `copyId`（`:132`）。修：加正向对照（可用加载器→成功／`"copied"`）。
- M-e N04 误引 `verify-ai-caption-drag.mjs`：`:4` 断言 win32、图片步骤 0 处、靠外部 `request.json` 驱动。修：删该引用（`smoke-work-images.mjs`＋`verify-character-panel.mjs` 已覆盖四条路径）。
- M-f P05(a) 零失败需 `package-archive.test.ts` 的 ZIP，而 ZIP 仅签名发布模式产出（`macos-release.mjs:47-49,81-88`；`preflightMacRelease` 需钥匙串 profile＋身份），本地 `--dir` 与基线 staging 均无 ZIP。修：写明来源或单列该文件。
- M-g U12 字段比对无被测对象（导入不启动 Electron），「单次测量函数」未命名。修：定导出名与字段来源（固定键集／golden）。

**次要**
- 单位：方案 §2.1/2.3/2.4/§4.2 仍写 MB（46.9／8.78／46.2／−10），实测为 MiB；核对表称 §4.2 已改 −10 MiB 与原文不符。
- U07 引 `build-desktop.mjs:15-17` 实为 preload 构建（`common` 在 `:12`，main/service `:13-14`），漏 `sourcemap:true`，未写 `bundleNextServer` 出自 `runtime-dependencies.mjs`。
- `slimmingFixture` 漏前置：staging 须为 `<project>/release` 下空目录且 app 在其内；project 需自写封存清单且 `files['package.json']` 等于 project `node_modules/pdfjs-dist/package.json` 摘要，app 内需同名文件；清单须含 6 个 `runtimeEntries` 且 sha256 匹配（模板 `release-optimization.test.ts:12-42`）。
- `mock.module` 的 `namedExports` 在 24.18 已弃用（实测警告），改 `exports`；被 mock 模块只能有 `loadSharp` 一个运行时导出；`matches()` 未入 U09b。

## 4 已核对正确
- U11 哈希 `0ce6cbdc…9e04` 一致；U13 字面量在 `inspect-packaged-app.mjs:100`、`packaged-resource-probe.cjs:29`。
- U01 `electronLanguages` 现缺（RED）、`packaging-config.test.ts:13` 用 v26 `validateConfiguration`、无键集合断言；U08 的 17 文件全在；U10 回归定位正确。
- U09 期望表 8 行与源码一致（`image-generation.ts:64-67`、`preview-image.ts:109-117`、`avatar-assets.ts:160-172`、`workspace-assets.ts:41-45`、`images.ts:43-45`、`chat-attachments.ts:28-31`、`application-restore.ts:119-120/215-216`、`scene-image.ts:15-17`）。
- U09b 机制实测可用：`--experimental-test-module-mocks --import tsx`＋绝对 file URL 成功拦截消费者的相对导入。
- P01/S01：builder 规则 `W===X||W.startsWith(X+'-')||W.startsWith(X+'_')`（26.15.3）→ mac 恰留 `{en,zh_CN}`（220→2，删 46.92 MiB），Win/Linux 留 `{zh-CN,en-US}.pak`。
- P02/P04：清单 2 个 specifier；`package-static` 顶层有 `runtimeDependencies`；基线 4,483 文件／577,917,250 B=551.14 MiB；可删 46.92+65.46+8.77=121.14 MiB ≥110 MiB（诚实可测）。
- P05(b)、N03（`lsof` 可用）、N05（`runs[].processes.metrics` 含 Browser）、SLIM-D（两份台账无该键，RED）成立。

## 5 仍需补充
修订 N1／N2／M-a…M-g 与次要项；补 §3.2/§3.3 变异包负例、§2.5 回滚、U12 导出名与字段来源。

VERDICT: FAIL

---

## 主代理核实与修订（2026-12-25）

| 审核项 | 核实结果 | 修订 |
|---|---|---|
| N1 `pixelDigest` 无外层 try | 属实：`preview-image.ts:49-50` 是独立函数，调用方 `matches()` 与 `run()` 各自有 try | SLIM-U09 把 `pixelDigest` 列入无 try 分支，并在期望表写明调用方 |
| N2 `importChatImage` 期望错 | 属实：`importChatImage` 先经 `normalizeChatAttachment`（文案"图片内容有误或像素过大"），`save()` 才直达 `saveImage` | SLIM-U09b 拆成 `save` 与 `importChatImage` 两个入口，各自期望文案 |
| M-a 动态导入不校验存在 | 属实：`runtime-dependencies.mjs:176-186` 对 `dynamic-import` 只用 `import.meta.resolve` | 方案 §2.2 增加"保留集文件必须存在且非空，否则整步失败"；SLIM-U03 改为由新规则保证 |
| M-b 封存校验时机 | 属实：裁剪路径只校验 `package.json`，全量校验在裁剪之后 | 方案 §2.3 增加"删除前逐项校验封存文件 SHA-256"；SLIM-U04 负例改为新规则保证 |
| M-c 单引号漏检 | 属实：`application-restore.ts:7` 用单引号 | SLIM-U07 改用 TypeScript AST 扫描 |
| M-d 空过风险 | 属实 | SLIM-U09b 增加正向对照（模式 C，真实 sharp）与 `copyId`、`matches()` 入口 |
| M-e 误引脚本 | 属实：`verify-ai-caption-drag.mjs:4` 断言 win32 且无图片步骤 | SLIM-N04 改为引用 `smoke-work-images.mjs` 与 `verify-character-panel.mjs` 的 `--image-paste`/`--image-preview` 模式 |
| M-f ZIP 来源 | 属实：本地 `--dir` 不产出 ZIP | SLIM-P05(a) 写明用 `ditto -c -k --sequesterRsrc --keepParent` 从同一应用打出 ZIP，不使用签名发布 |
| M-g U12 无被测对象 | 属实 | 方案 §3.5 定名 `createReport`/`measurePackagedRun`/`summarizeReport`；SLIM-U12 用合成输入断言键集 |
| 次要：单位 | 属实 | 方案与用例统一 MiB（46.92／约 8.8／约 46.2／−10 MiB） |
| 次要：构建选项 | 属实 | SLIM-U07 改为与 `build-desktop.mjs:12` 的 `common` 完全一致，service 加 `bundleNextServer` |
| 次要：夹具前置 | 属实 | SLIM-U02 写明 staging、封存清单、6 个入口与 sha256 的前置条件 |
| 次要：`namedExports` 弃用 | 属实（实测警告） | SLIM-U09b 改用 `exports` |
| 补充：变异包负例、回滚 | 属实 | 新增 SLIM-P07（三种变异包）与 SLIM-D 回滚演练 |
