# 703 测试用例独立审核（第三轮）

审核方式：独立子代理（只读），2026-12-25。审核对象：`docs/703-package-slimming-test-cases.md` 第四版，只核对第二轮问题是否解决。以下为子代理返回的原文；主代理核实与修订见文末。

---

我先读取 AGENTS.md 与四份核心文档，再对照源码逐条核实第二轮问题是否真正落地。

# 703 用例第四版复审（只读）

## 1 结论
**不通过**（4 项主要问题，均为文档级，修完即可进 RED，无需改源码）。只读核对：未改/建/删文件、未构建打包、未启动应用、未联网；读源码与 `release/.staging` 产物，跑 2 条不落盘内存探针（Node 24.18.0）。

## 2 第二轮逐条
- **N1 已解决**：AST 探针确认 `preview-image.ts:50`（pixelDigest）`outerTry=null`，已入无 try 分支；12 处 `sharp(` 的外层 try 与调用之间均无函数/箭头/类/内层 try，规则可满足。
- **N2 已解决**：`save()`（`workspace-assets.ts:33`）直达 `saveImage`（文案 `:47-48`）；`importChatImage`（`:36-40`）先经 `normalizeChatAttachment`（`chat-attachments.ts:46-47`）。两入口期望文案与源码逐字相符。
- **M-a/M-b 已解决**：§2.2 存在性校验、§2.3 删除前全量封存校验已写明，且与源码相符（`dynamic-import` 只走 `import.meta.resolve`；删除前仅校验 `package.json`，全量校验在 `inspect-packaged-app.mjs:56-58`）。U03/U04 负例可执行。
- **M-c 已解决**：U07 改 AST；`application-restore.ts:7` 确为单引号。
- **M-d 已解决**：模式 C、`copyId`、`matches()` 已入表（残留见 Y1）。
- **M-e 部分解决**：`smoke-work-images.mjs` 覆盖封面/场景图；`verify-character-panel.mjs:18-19` 有 `--image-paste/--image-preview`，`:730/734` 覆盖复制与另存为、`:453` 覆盖对话粘贴。**但路径 3 的 `avatar-assets` 未被覆盖**：`stageSelected` 仅由 `desktop/main/index.ts:933`（原生选择器 IPC）与单测调用，脚本 `uploadArtwork`（`:259-275`）走 `/api/novels/…/characters/…` Web 路由，`src/` 内无 `avatar-assets` 引用。建议：路径 3 改写为"角色立绘/头像 Web 路由"并删去 `avatar-assets` 声明，或新增驱动设置页头像 IPC 的步骤。
- **M-f 部分解决**：`package-archive.test.ts:31-34` 要求全部条目以 `玄印写作.app/` 开头且文件表与 `inspectPackagedApp` 一致；`app-builder-lib/out` 内无 `ditto`（正式 ZIP 非 ditto 产物）；基线包 `xattr -lr` 实测 5474 条（`com.apple.provenance`），`--sequesterRsrc` 会封存为 `__MACOSX/…` 条目，同时破坏前缀与文件表断言。建议：P05(a) 增加 ZIP 自检（无 `__MACOSX/`、`._` 条目才可作输入），或对 ZIP 派生副本先 `xattr -cr`。
- **M-g 部分解决**：导出名可拆（`benchmark-release.mjs:8-10` 导入即抛错，RED 成立），`createReport` 6 键、`medians` 4 键、单轮 11 键与现实现一致；但"单轮对象键恰为…"无被测对象（`measurePackagedRun` 须启动应用），只能自造自证 → 空过；"只允许新增字段"与"键恰为"自相矛盾。建议：改 golden 报告断言或删该条。
- **次要 1 部分**：46.92／8.8／46.2／−10 已改 MiB；§2.4 依据仍写 33.2/29.6/15.9/16.2 MB，§4.1 基线 551.1 MiB 与用例 551.14 MiB 不一致。
- **次要 2/3/4 已解决**：U07 选项与 `build-desktop.mjs:12` 逐项一致、`bundleNextServer` 由 `runtime-dependencies.mjs` 导出，探针实测产物无 `require("sharp")`、含 `import("sharp")`、metafile 为 `dynamic-import`；U02 前置与 `release-optimization.test.ts:12-42` 一致；U09b 已用 `exports`。

## 3 新引入的问题
**阻断**：无（X1 若被硬编码为分支断言则升为阻断）。
**主要**
- **X1**：U09 把 `application-restore.ts:120/:216` 列为"无外层 try"，探针显示其最近外层 try 在 `:106/:205`，`hasCatch=false, hasFinally=true`（try/finally）。断言无 try 会使正确实现判失败。建议：增设"外层 try 无 catch"分支，或统一改为"同一语句块内前置 `loadSharp()`"，并订正 U09b"该处无 `try`"。
- **X2**：P06（开关关闭后 `inspectPackagedApp` 仍通过）与 SLIM-D（关闭开关后打包用例通过）同 §3.2/P07 冲突——新负例断言落在 `verifyProjectResources`，开关关闭时包内仍有 38 个清单外 `query_compiler*` 与未封存 pdfjs 文件，必被拒绝。建议：写明校验侧断言与同名开关联动（关闭时降级为记录）。
- **X3**：P07 第 3 条（删除保留集文件）无实现归属——§3.2 只列两条负例，SLIM-S 三个 `unexpected*` 纯函数均只查"多出"。建议：增列"保留集缺失"函数与断言。
**次要**
- **Y1**：U09b `matches()` 在 A/B 下可能空过（前置 `run()` 失败未写 `copied`，`preview-image.ts:81-83` 提前返回 false）；建议断言 matches 阶段确有 `loadSharp` 调用。
- **Y2**：单位/数字残留（见次要 1）。
- **Y3**：`scene-image.ts`、`chat/images.ts` 经 `@desktop/…` 别名导入加载器，第二轮仅实测相对导入；建议用调用计数断言 mock 生效。

## 4 仍需补充或改写
修 X1–X3、M-e、M-f、M-g 与 Y1–Y3 后再进入 RED。

VERDICT: FAIL

---

## 主代理核实与修订（2026-12-25）

| 审核项 | 核实结果 | 修订 |
|---|---|---|
| X1 try/finally | 属实：两处外层是 `try{…}finally{if(engine)await engine.close()}`，无 `catch` | SLIM-U09 改为"最近语句块内文本序在前、其间无函数/内层 try"的统一规则，并写明 try/finally 与无 try 两类位置；表格列改为"外层无 catch 时的去向" |
| X2 开关与负例冲突 | 属实 | 方案 §3.2 与 SLIM-P06 写明校验侧负例受同名开关控制，关闭时降级为记录 |
| X3 保留集缺失 | 属实 | 新增纯函数 `missingCompilerFiles`，SLIM-P07 第 3 条与 SLIM-S 归属到它 |
| M-e 头像路径 | 属实：`stageSelected` 只由 `desktop:avatar-choose` IPC（`desktop/main/index.ts:918-935`）与单测调用 | SLIM-N04 第 3 条改为单独驱动：在主进程替换 `dialog.showOpenDialog`（基线包实测属性可写），渲染层调用 `window.desktop.chooseAvatar`（桥接已确认存在） |
| M-f ZIP 扩展属性 | 属实：基线包有 5474 条 `com.apple.provenance` | SLIM-P05(a) 改为先 `cp -R` + `xattr -cr` 再 `ditto -c -k --keepParent`，并自检无 `__MACOSX/` 与 `._` 条目 |
| M-g 字段断言 | 属实 | SLIM-U12 改为 golden 键快照 + "包含"断言，删除自相矛盾的"恰为" |
| Y1 `matches()` 空过 | 属实 | SLIM-U09b 要求先完成成功的 `run(copy)`，并断言 `loadSharp` 调用计数 ≥ 1 |
| Y2 单位残留 | 属实 | 方案 §2.4 依据与 §4.1 统一 MiB（基线 551.14 MiB） |
| Y3 别名导入 | 属实 | SLIM-U09b 三种模式都断言 `loadSharp` 计数 ≥ 1 |

第三轮审核结论为"修完即可进 RED"；本轮修订后不再追加审核轮次，直接进入 RED 与实现，修订内容由后续独立代码审核复核。

## 主代理补充核实（第三轮之后，2026-12-25）

第二轮 M-a 的前提经实测不完全准确：用现有 `verifyRuntimeDependencies` 校验一个引用了不存在文件的 `dynamic-import` 清单，结果是 `Error ENOENT … realpath '…/node_modules/pkg/runtime/missing.js'`，即现有校验**会**拒绝，只是没有明确信息，也不检查非空。方案 §2.2 与 SLIM-U03 的措辞已按实测改正；新增的显式存在性校验保留（给出明确错误并覆盖非空要求）。
