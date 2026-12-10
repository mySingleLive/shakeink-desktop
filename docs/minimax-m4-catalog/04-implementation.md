# MiniMax 目录修复实现

前置产物：[调研](01-research.md)、[技术方案](02-product.md)、[专项用例](03-test-cases.md) 及其两轮独立审核（[05-test-review.md](05-test-review.md)）。实现日期：2026-12-08（Asia/Shanghai）。

## 行为变化

- `desktop/shared/provider-capabilities.ts`：新增 `MiniMax-M4` 与 `MiniMax-M3.1-Flash`（TEXT、contextWindow 1,000,000、thinkingLevels low/medium/high/xhigh/max、defaultThinking max、testEffort low、来源 OpenAI SDK 官方页；无 subscriptionOnly、maxOutputTokens、notes）；移除 M2.7 / M2.7-highspeed / M2.5 / M2.5-highspeed / M2.1 / M2.1-highspeed / M2 整行；`MiniMax-M3`、`MiniMax-M3.1-Flash-Preview`、`image-01` 未改一字。
- `desktop/shared/builtin-model-catalog.ts`：新增 `minimaxRetired` 精确 ID 集合（7 项，注释写明官方下线通知与核对日期），并在 `excludedBuiltinModel` 增加 `provider === 'minimax' && minimaxRetired.has(id)` 的独立 early-return（位于结尾 `return !!known && (...)` 之前，不受短路影响；与 kind 无关）。
- `desktop/shared/verified-model-seeds.json`：MiniMax TEXT 种子改为 M4 / M3.1-Flash / M3，`checkedAt` 2026-12-08。
- 新增 `docs/minimax-m4-catalog/official-seeds-research.json`（schema 与 2026-10-15 记录一致，只含 minimax TEXT 一行；`retirements[]` 记 7 个已下线 ID、shutdownDate 2026-11-18、note 记 2026-10-19）。
- `tests/unit/builtin-model-catalog.test.ts` 的 MC-01 去掉两条「种子 ↔ 研究记录」断言并改名，其余断言保留；该核对由 MM-11 以运行时枚举研究记录的方式覆盖。

效果：线上实时返回的 M4 / M3.1-Flash 进入候选并带 1M 上下文与五档思考强度；线上仍回传的 7 个已下线 ID 在发现、快照读取、快照写入、种子、对话框保存/测试五条路径上一致过滤，不进入 `unknownCapabilityIds`，`complete` 保持 true。

## 源码入口

`desktop/shared/provider-capabilities.ts`、`desktop/shared/builtin-model-catalog.ts`、`desktop/shared/verified-model-seeds.json`、`docs/minimax-m4-catalog/official-seeds-research.json`、`tests/unit/builtin-model-catalog.test.ts`、`tests/unit/model-catalog-refresh.test.ts`、`tests/unit/byok-catalog.test.ts`、`tests/unit/model-settings.test.ts`。

## 红灯与绿灯

命令（Node v24.18.0）：`node --import tsx --test --test-reporter=tap --test-name-pattern="MM-|MC-" tests/unit/builtin-model-catalog.test.ts tests/unit/model-catalog-refresh.test.ts tests/unit/byok-catalog.test.ts tests/unit/model-settings.test.ts`

| 阶段 | 结果 |
| --- | --- |
| 未实现（红灯） | 45 项：31 通过、14 失败；失败恰为 MM-01、MM-02、MM-03、MM-04、MM-05、MM-06、MM-08、MM-09、MM-10、MM-11、MM-12、MM-13、MM-14、MM-15。MM-07、MM-17、MM-18 与全部既有 MC-/B- 用例保持绿 |
| 实现后（绿灯） | 45 项：45 通过、0 失败 |

## 静态检查

- `npm run typecheck`：退出 0。中途修掉一处本轮新增测试的类型问题（`tests/unit/model-catalog-refresh.test.ts` 中 `find(...)` 结果补显式 `CatalogEntry` 标注）。
- `npm run typecheck:foundation`：仍失败于 `desktop/main/novel-import-files.ts(9,27)` 的 `word-extractor` 缺类型声明。仓库已有 `desktop/shared/word-extractor.d.ts`，但 `tsconfig.foundation.json` 的 include 不含 `desktop/shared/**`，属既有配置缺口，与本轮改动无关，未处理。

## 未改动

`classify`、`modelChoices`、`ModelConfigurationDialog`、刷新与持久化、迁移与备份、其他供应商、IMAGE 范围行为、`MiniMax-M3.1-Flash-Preview` 的订阅限定语义；未新增 `shutdownDate`；未按名称或前缀推断类别。

## 证据边界

本文件只记录实现与定向用例；全量用例与真实目标系统验证（MM-16）见 [07-verification.md](07-verification.md)。未使用真实 Key、未发起付费调用。
