# 703 程序包瘦身实施记录

前置：[调研](703-package-slimming-research.md) → [方案](703-package-slimming-plan.md) → [方案独立审核](703-package-slimming-plan-review.md) → [测试用例](703-package-slimming-test-cases.md) 及三轮独立审核（[一](703-package-slimming-test-cases-review.md)、[二](703-package-slimming-test-cases-review-2.md)、[三](703-package-slimming-test-cases-review-3.md)）。

执行顺序：先写新增用例并确认 RED，再实现，再跑 GREEN。RED 证据：`docs/evidence/package-slimming-20261225/red-round1.tap`（30 项中 23 项失败，7 项既有/回归通过）。

## 1. 改动清单

### 1.1 打包与校验

| 文件 | 改动 |
|---|---|
| `electron-builder.config.cjs` | 新增 `electronLanguages: ['zh_CN','zh-CN','en','en-US']` |
| `scripts/packaging-slimming.mjs`（新增） | 三条规则开关（`queryCompilers`、`pdfjsUnsealed`、`foreignLibc`）、`configureSlimmingRules`/`resetSlimmingRules`、宿主 libc 判定、libc 过滤纯函数、语言包/编译器/pdfjs 的平台无关纯函数 |
| `scripts/runtime-dependencies.mjs` | `verifyRuntimeDependencies(appRoot, {targetPlatform, hostLibc})`：可选依赖按 libc 过滤，父包无剩余变体时失败，返回 `skipped` 与 `libc` 判定；`prunePackagedDependencies` 增加 `options`，在删除前完成 Prisma 保留集存在性校验与 pdfjs 封存全量校验，再删除清单外 `query_compiler*` 与未封存 pdfjs 文件，返回 `prunedFiles`、`removedPackages`；两处导出补 JSDoc 参数类型 |
| `scripts/inspect-packaged-app.mjs` | 生产依赖检查改为按运行清单推导编译器；`verifyProjectResources` 增加三条受开关控制的负例（多余编译器、缺失编译器、未封存 pdfjs）；新增 `verifyPackagedLocales` |
| `scripts/packaged-resource-probe.cjs` | 按运行清单加载编译器并断言无多余、无缺失 |
| `scripts/package-desktop.mjs`、`scripts/package-adhoc-macos.mjs` | afterPack 调用 `verifyPackagedLocales`，静态报告记录 `locales`、`prunedFiles`、`removedPackages` 数量 |

### 1.2 sharp 按需加载

| 文件 | 改动 |
|---|---|
| `desktop/shared/sharp.ts`（新增） | `loadSharp(loader = importSharp)`：缓存成功的 Promise，失败不缓存；运行时只导出 `loadSharp` |
| `desktop/main/image-generation.ts` | 类型导入 `Metadata`；`validateImage` 的 `try` 内首句 `await loadSharp()` |
| `desktop/main/preview-image.ts` | `pixelDigest` 函数入口与 `run()` 签名校验之后各 `await loadSharp()` |
| `desktop/main/avatar-assets.ts` | 类型导入 `OutputInfo`；`try` 内首句 `await loadSharp()` |
| `desktop/service/workspace-assets.ts` | `saveImage` 的 `try` 内首句 |
| `desktop/handlers/chat/images.ts` | 循环 `try` 内、`readAttachment` 之后 |
| `desktop/service/chat-attachments.ts` | `try` 内首句 |
| `desktop/service/database/application-restore.ts` | 两处拆开组合声明，`readBoundedBytes` 之后、`sharp(` 之前 |
| `src/lib/services/scene-image.ts` | `decodeSceneImage` 的 `try` 内首句 |

### 1.3 验证工具（子代理实现，文件范围互不重叠）

| 文件 | 内容 |
|---|---|
| `scripts/benchmark-release.mjs` | 拆出 `createReport`、`measurePackagedRun`、`summarizeReport`；导入不再执行；每轮新增 `swap` |
| `scripts/benchmark-release-paired.mjs`（新增） | 同会话 ABBA 成对驱动，输出两侧中位数、成对差值、四分位距与 `verdict` |
| `scripts/measure-package-size.mjs`（新增） | 逻辑字节、文件数、gzip 估算、目录树 SHA-256、可选 ZIP |
| `scripts/verify-image-paths-packaged.mjs`（新增） | 打包应用四条图片路径驱动 |
| `tests/unit/benchmark-script.test.ts`、`tests/fixtures/benchmark-report-keys.json`（新增） | SLIM-U12 |

### 1.4 测试

新增 `tests/unit/package-slimming.test.ts`（SLIM-U02–U05、U11、U13、SLIM-S）、`tests/unit/sharp-lazy-loading.test.ts`（SLIM-U06、U07、U09、U09b 九个入口）、`tests/unit/scene-image-decode.test.ts`（SLIM-U10 回归）、`tests/fixtures/sharp-load-failure-probe.ts`（行为探针）；`tests/unit/packaging-config.test.ts` 增加 SLIM-U01。既有断言未改。

## 2. 与方案的偏差

1. **存在性校验的措辞**：第三轮审核认为现有校验不检查动态导入文件是否存在；主代理实测现有 `realpath` 会以 ENOENT 拒绝。实现仍保留显式校验（存在、普通文件、非空、realpath 一致），方案与用例措辞按实测改正。
2. **JSDoc 参数类型**：为让 TypeScript 正确推断 `options` 与 `session`，两个导出函数补了 JSDoc；不改变运行时行为。
3. **行为探针范围**：`application-restore.ts` 两处需要 PGlite 引擎与备份目录，只做结构断言，不做行为探针（用例文档已写明）。
4. **2.6（Windows/Linux 根目录许可证副本）**：本轮不纳入。

## 3. 实施过程中确认的既有失败（与本轮无关）

- `npm run typecheck` 与 `npm run typecheck:foundation`：`tests/unit/root-maintenance-main-review.test.ts:188` 的 `Cannot find name 'CloseOwner'`；该文件在工作区中已被修改（未提交），本轮未触碰。
- 改动前核心用例基线的两项失败：`renderer-prompts.test.ts` 的 RPM-12、`root-maintenance-main-review.test.ts` 的 M71-12。

## 4. 打包后的补充改动（2026-12-25）

1. **清理空目录**：首轮优化包实测发现 pdfjs 被删文件留下了 6 个空目录（`build/`、`web/`、`web/images`、`iccs/`、`image_decoders/`、`legacy/image_decoders/`、`legacy/web/images`）。`prunePackagedDependencies` 在删除文件后清理 `node_modules/pdfjs-dist` 下变空的目录，返回 `prunedDirectories`；SLIM-U04 增加对应断言。
2. **ZIP 生成参数**：本机 `xattr -cr` 无法移除 `com.apple.provenance`（实测前后计数不变），默认 `ditto` 参数会生成 5,473 个 `._` 条目。`scripts/measure-package-size.mjs --zip` 改用 `ditto -c -k --keepParent --norsrc --noextattr --noqtn --noacl` 并保留 `cleanEntries` 自检；SLIM-P05(a) 的措辞同步。
3. **图片路径驱动的边界**：`scripts/verify-image-paths-packaged.mjs` 在主进程内一次性隔离剪贴板、`dialog.showOpenDialog` 与 `dialog.showSaveDialog`，用于自动化；这不等于操作系统原生对话框验收（基线实测四条路径全部通过，证据在 `docs/evidence/package-slimming-20261225/native-images-baseline/`）。

## 5. 独立代码审核后的修复（2026-12-25）

独立代码审核结论为"有条件通过"，原文与核实记录见[代码审核](703-package-slimming-code-review.md)。已修复：

1. 保留集为空时裁剪与验包一致（`unexpectedCompilerFiles` 返回空，探针跳过编译器检查）。
2. 探针负例受同名开关控制：规则状态经 `SHAKEINK_SLIMMING_RULES` 传入子进程。
3. 历史包验证：可用同一环境变量关闭两条规则后验包。
4. 嵌套安装的 musl 变体同样被删除；`removedPackages` 取 `removed ∪ skipped` 去重。
5. 清单外条目若是目录或符号链接，在删除前拒绝。
6. pdfjs 元数据回写补注释。
7. SLIM-U06 改为在独立子进程里验证冷缓存并发共享与失败不缓存。

新增用例：SLIM-U05 嵌套变体、SLIM-U05 环境变量覆盖、SLIM-S 保留集为空、SLIM-U06 冷缓存。修复后新增用例 42/42 通过。

中位数口径：`benchmark-release.mjs` 保持原有取法（偶数取上中位，命令行历史行为不变）；成对驱动用"偶数取中间两数均值"。测量脚本的逻辑字节不含符号链接与目录，gzip 估算为单条 gzip 流，不能与 ZIP 直接比较。

## 6. 证据

- RED：`docs/evidence/package-slimming-20261225/red-round1.tap`
- GREEN（打包规则 24/24）：`green-packaging-round2.tap`
- GREEN（sharp 行为 11/11）：`green-sharp-round3.tap`
- 类型检查：`typecheck.log`、`typecheck-foundation.log`
- 构建与打包：`optimized-build.log`、`optimized-package.log`
