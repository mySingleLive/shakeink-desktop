# MiniMax 目录方案复审（第二轮）

复审日期：2026-12-08（Asia/Shanghai）。复审角色：独立子代理 `verifier`（只读；未修改文件、未运行测试、未使用真实凭据、未发起付费调用）。范围：修订后的 `docs/minimax-m4-catalog/01-research.md`、`02-product.md`，对照上一轮 `docs/reviews/2026-12-08-minimax-m4-catalog-plan-review.md`。

## 结论

**仍需修订：R1、R2 两项必须改**（均为文档事实校正与规格补全，不涉及技术方向返工）；修订后可进入专项用例阶段。技术方向与源码吻合，「已下线精确 ID 集合」机制在代码层成立，M1–M8 与 W1 逐条落实。本结论是文档复审结论，不代表实现完成、代码已改、线上已复验或任何测试已通过。

## 复审发现的关键事实

复审在仓库中发现一份 2026-12-08 17:02:38 的真实 catalog-only 报告 `docs/evidence/byok/real-20261208090238039.json`（早于本轮文档修订），内容回答了调研「待实测」的全部问题：

- minimax/TEXT `models` 8 条：MiniMax-M3、M2.7、M2.7-highspeed、M2.5、M2.5-highspeed、M2.1、M2.1-highspeed、M2。
- `unknownCapabilityIds` 为 `["MiniMax-M4", "MiniMax-M3.1-Flash"]`；`complete: false`；带「目录含尚未确认输出能力的型号…」警告。
- 报告 `passed: true`，但 `passed` 只表示目录读取成功，M4 并未出现在 `models` 中——这是 M2 所指风险的实例。
- minimax/IMAGE `models` 为空。
- 报告不含密钥。

## 必须再改

- **R1（高）** 调研「待实测」与仓库既有证据矛盾，且遗漏决定性事实。建议：把该节改写为「已实测（修复前基线）」并引用报告；把方案决定一的条件句改为已实测事实；在质量门补「须在实现后重新运行并断言 post-fix 报告，既有基线不构成 post-fix 证据」。
- **R2（中）** MC-01「候选研究记录集合」未列出具体文件。建议：写死候选恰为两个文件及各自承载范围，断言 `checkedAt === seed.checkedAt` 的匹配记录有且仅有一条，并写明新记录 minimax 行的 `ids` 与 `sources`。

## 机制核对（摘要，均为复审实际读码）

- `excludedBuiltinModel` 在 `classify` 之前调用：`model-configuration.ts:325` → `:326`；已下线 ID 不进入 `unknownCapabilityIds`，`complete` 保持 true。
- `modelChoices`（`builtin-model-catalog.ts:30`）与 `builtinModels`（`:21`）过滤；`offlineCatalog`（`:39-41`）本身不过滤，但两个使用点（`model-catalog-repository.ts:41-42`、`ModelConfigurationDialog.tsx:175→216`）都在下游再过滤。
- `ModelCatalogRepository.read`（`:31`）与 `replace`（`:42`）都经过 `modelChoices`；旧快照中的已下线 ID 立即不再显示，新快照不再写入。
- `savedDraft`（`:158`）阻止保存，`test()`（`:207`）先过同一校验；主进程 `ModelConfigurationService.test()`（`model-configuration.ts:112-116`）本身不校验，与腾讯先例同构。
- 新分支必须是 early-return 或独立 `||` 项：已下线 ID 移出静态表后 `known` 为 undefined，结尾 `return !!known && (...)` 会短路。
- IMAGE 范围与其他供应商不受影响；既有断言仍绿（`byok-catalog.test.ts:127-128`、`model-catalog-refresh.test.ts:23-26,34,38`、`model-settings.test.ts:172,513`）。

## 建议项

S1 旧快照不自愈边界（pre-fix 快照的 `complete: false` 警告保留到下次成功刷新）；S2 新分支不限 kind 与腾讯同构，用例断言 IMAGE 不受影响即可；S3 主进程 `test()` 无独立拦截，用例显式记录；S4 方案中「来源清单不含本轮主改文件」应精确为「不含 `desktop/shared/provider-capabilities.ts`」；S5 `retirements[].shutdownDate` 取正式下线日 2026-11-18、`note` 记 2026-10-19；S6 新记录 `providers[]` 只含 minimax 一行；S7 报告 `catalogs` 是数组，应按 provider/kind 查找；S8 新增两项 contextWindow 1,000,000 与现状一致；S9 上一轮 S1–S7 已落实。

## 专项用例阶段必须覆盖（复审清单）

- A 已下线集合：A1 `excludedBuiltinModel` 对 7 个 ID 为 true 且为精确匹配；A2 分支在静态表已移除的前提下仍生效；A3 `discoverCatalog` 结果 `complete === true`、`unknownCapabilityIds` 不含已下线 ID、无相关警告；A4 `builtinModels` 不含已下线 ID（即使种子表仍含）；A5 `modelChoices` 实时与缓存一致过滤；A6 仓库 `read` / `replace` 不含已下线 ID；A7 `offlineCatalog` 不过滤这一事实被显式记录且使用点最终输出不含；A8 IMAGE 范围回归。
- B M4 / M3.1-Flash 能力：B1 静态表取值；B2 七个 ID 已移除且未写 `shutdownDate`；B3 live 目录命中并带 1M 与五档；B4 档位菜单与 `reasoning_effort` 下发；B5 M3 与已移除的 M2.7 档位仍为空。
- C MC-01：C1 候选记录恰为两个且匹配唯一；C2 MiniMax 三种子命中新记录、其余命中旧记录；C3 ID 与来源双断言、新记录 minimax 行取值；C4 `builtinModels` 命中与来源形态；C5 新文件 schema 与 `retirements[]` 恰含七个 ID。
- D 对话框与持久化：D1 缓存路径清空并要求重选；D2 刷新路径自动替换；D3 `savedDraft` 与 `test()` 拦截；D4 权威目录不回补种子、加载期不闪回旧种子。
- E 连接测试：E1 `finish_reason: "length"` → `OUTPUT_TRUNCATED`，与 `PERMISSION_DENIED` 区分；E2 无 `maxOutputTokens` 时预算 2048 且不引入猜测值。
- F 真实目标系统验证：F1 post-fix 重新运行；F2 断言报告内容并记录 `unknownCapabilityIds` 与 `complete`；F3 不得以脚本 `passed` 或既有基线充当证据；F4 应用内确认；F5 不使用 `verify-model-catalog-refresh.mjs`。

## 实际读取

文档：本轮两份文档与上一轮审核记录。源码：`builtin-model-catalog.ts`、`model-catalog-repository.ts`、`model-configuration.ts`（`:1-180`、`:260-380`）、`provider-capabilities.ts`、`provider-model-ids.ts`、`model-catalog.ts`、`verified-model-seeds.json`、`ModelConfigurationDialog.tsx`（`:80-230`）、`thinking-effort.ts`、`provider-family.ts`、`provider.ts`（`:40-100`）、`scripts/verify-byok.ts`、`scripts/verify-model-catalog-refresh.mjs`（`:1-52`）、`package.json`、`tsconfig*.json`、`.ignore`、`.gitignore`、`AGENTS.md`、`docs/implementation-boundaries.md`、`docs/model-catalog-fix/02-product.md` 与 `official-seeds-research.json`、两份台账相关段落、基线报告。测试：`builtin-model-catalog.test.ts`、`model-catalog-refresh.test.ts`、`byok-catalog.test.ts`、`model-settings.test.ts`、`tests/integration/byok-sdk.test.ts`。官方页面本轮未重新抓取，沿用上一轮 2026-12-08 的读取结论与基线报告实测。

## 主代理处理记录（2026-12-08）

R1、R2 与 S1–S7 已按复审意见修订入调研与方案；基线报告经主代理亲自核对，内容与复审描述一致、不含密钥。修订后进入专项用例阶段。
