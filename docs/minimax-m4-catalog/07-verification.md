# MiniMax 目录修复验收

日期：2026-12-08（Asia/Shanghai）。范围：`docs/minimax-m4-catalog/` 本轮的调研、方案、用例、实现与审核记录。本文件只记录实际执行的检查；未执行项明确标注。

## 审核与实现顺序

调研 → 技术方案与独立审核 → 复审修订 → 专项用例与两轮独立审核 → 红灯 → TDD 实现 → 独立代码审核 → 定向与全量用例 → 构建与应用内运行。独立审核记录：`docs/reviews/2026-12-08-minimax-m4-catalog-plan-review.md`、`-2.md`、`docs/minimax-m4-catalog/05-test-review.md`、`06-code-review.md`。代码审核结论为「有条件通过」，条件 M-A（台账）与 M-B（文档行号）已处理。

## 定向执行

| 项目 | 结果 |
| --- | --- |
| 未实现红灯 | `node --import tsx --test --test-reporter=tap --test-name-pattern="MM-|MC-"` 四文件：45 项，31 通过、14 失败；失败恰为 MM-01、MM-02、MM-03、MM-04、MM-05、MM-06、MM-08、MM-09、MM-10、MM-11、MM-12、MM-13、MM-14、MM-15 |
| 实现后绿灯 | 同命令：45/45，0 失败 |
| 补充断言后复跑 | 按代码审核建议为 MM-01 增加「与 kind 无关」直接断言、为 MM-03 增加种子路径能力断言后复跑：45/45，0 失败 |

## 静态检查

| 项目 | 结果 |
| --- | --- |
| `npm run typecheck` | 退出 0 |
| `npm run typecheck:foundation` | 失败于 `desktop/main/novel-import-files.ts(9,27)`：`word-extractor` 缺类型声明。仓库已有 `desktop/shared/word-extractor.d.ts`，但 `tsconfig.foundation.json` 的 include 不含 `desktop/shared/**`；与本轮改动无关，未处理 |

## 全量用例

命令（Node v24.18.0）：`node --import tsx --test --test-reporter=tap tests/unit/*.test.ts tests/integration/*.test.ts`（等价于 `npm test`），日志 `docs/evidence/minimax-m4-catalog/full-final.tap`。

结果：5519 项，5490 通过、29 失败、0 取消、0 跳过，耗时约 28 分钟。

失败归属：29 项全部位于与本轮改动无导入关系的文件——`tests/unit/lotm-import-audit.test.ts`、`novel-import-character-performance.test.ts`、`novel-import-classification.test.ts`、`novel-import-pdf-source-text.test.ts`、`novel-import-scene-roster-eligible-budget.test.ts`、`novel-import-scene.test.ts`、`novel-import-session.test.ts`、`release-optimization.test.ts`、`work-lease-main-review.test.ts`（SIGABRT）。已逐个检索这些文件，均未导入 `provider-capabilities`、`builtin-model-catalog`、`verified-model-seeds`、`official-seeds-research`、`thinking-effort` 或 `model-catalog`。本轮 18 条 MM-* 用例在全量运行中全部通过。

未做的事：没有修复前的全量基线可对比，因此「29 项均为既有失败」是依据导入关系与领域归属的判断，不是与基线的逐项比对；历史记录（`docs/520-lines-import-performance-verification.md`）曾记录全量存在既有失败。

## 构建与应用运行

| 项目 | 结果 |
| --- | --- |
| `npm run build` | 退出 0（`prisma generate` → Next UI → `build-desktop`），日志 `docs/evidence/minimax-m4-catalog/build.log` |
| 应用启动 | `npm start`（Electron 开发模式），数据目录 `~/Library/Application Support/ShakeInk`；运行约 1 小时后被后台任务上限回收，非崩溃 |
| 应用内证据 | 运行日志出现多条 `AI SDK Warning (openai.chat / MiniMax-M4)`，即应用内选中并实际调用了 MiniMax-M4；日志无目录读取或分类错误 |

## 真实目标系统验证（MM-16）

- 修复前基线：`docs/evidence/byok/real-20261208090238039.json`（2026-12-08 17:02，catalog-only，不含密钥）。实测线上返回 M3 与 7 个已下线 M2.x；`unknownCapabilityIds` 为 `["MiniMax-M4","MiniMax-M3.1-Flash"]`、`complete: false`；`passed: true` 但 M4 不在 `models` 中。该报告是修复前证据，**不作为**修复后验证。
- 修复后线上目录报告：**未执行**。需重新运行 `scripts/verify-byok.ts --providers=minimax --catalog-only`（6 条 provider 凭据条目），并断言 `catalogs` 中 minimax/TEXT 项的 `models` 含 M4 与 M3.1-Flash、不含 7 个已下线 ID、`complete === true`、`unknownCapabilityIds` 为空；minimax/IMAGE 项 `models` 仍为空而 `complete` 由 false 变 true。
- 应用内确认：日志显示已用 MiniMax-M4 发起真实调用；**用户确认待回**。

## 覆盖映射

| 用例 | 实际证据 |
| --- | --- |
| MM-01、MM-03、MM-04、MM-06、MM-08、MM-11、MM-17、MM-18 | 定向与全量用例均通过；`tests/unit/builtin-model-catalog.test.ts` |
| MM-02、MM-05、MM-07、MM-09 | 同上；`tests/unit/model-catalog-refresh.test.ts`（含真实文件系统快照） |
| MM-10、MM-15 | 同上；`tests/unit/byok-catalog.test.ts`（含请求体与错误码断言） |
| MM-12、MM-13、MM-14 | 同上；`tests/unit/model-settings.test.ts`（真实组件定向） |
| MM-16 | 部分：修复前基线报告已读；应用内日志有 M4 调用；修复后目录报告未执行；用户确认待回 |

## 验证边界与未完成项

- 未使用真实 Key 发起付费调用；`verify-byok` 只读目录。
- 未执行修复后的线上目录报告，也未取得用户对应用内列表的确认；这两项完成前不得宣称「真实目标系统验证通过」。
- 未在 Windows 或安装包上验证；未使用 `scripts/verify-model-catalog-refresh.mjs`（Windows 专用、DeepSeek 夹具）。
- 已知残留风险：主进程 `ModelConfigurationService.test()` 与 `ModelRepository.prepareModel()` 不校验 `excludedBuiltinModel`，防线在渲染层（与腾讯先例同构，非本轮引入）；根因会随下一个新模型复发（MiniMax 的 OpenAI 兼容列表无模态字段，合规解只有维护精确 ID 清单）；`typecheck:foundation` 的既有失败未处理。
