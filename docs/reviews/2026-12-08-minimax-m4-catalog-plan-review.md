# MiniMax 目录调研与技术方案独立审核

审核日期：2026-12-08（Asia/Shanghai）。审核角色：独立子代理 `verifier`（只读；未修改任何文件、未运行测试、未使用真实 Key、未发起付费调用）。范围：`docs/minimax-m4-catalog/01-research.md`、`02-product.md`。

## 结论

方案结论：**有条件通过**。技术方向正确且合规，官方事实（ID、1M 上下文、五档 effort、默认 max、M3 不可调、M4 / M3.1-Flash 思考不可关）逐条核对全部属实；但当前文档版本不可直接进入实现，须先修订 M1–M4（及 M5–M8），修订后可复审。本结论是文档审核结论，不代表代码已实现、线上已调用或已验证通过。

## 核查方法

- 逐条抽查调研的 12 条源码引用：10 条完全准确，2 条措辞或范围偏差（其中 M7 见下；另一条编号 W1 的展开内容在审核返回后另行追问，见本文末尾）。
- 抓取并核对官方页面：模型调用、OpenAI SDK、获取模型列表（OpenAI / Anthropic）、模型列表、模型发布、定价概览、模型概览、M Plan 概览、llms.txt。
- 追踪 `classify` → `entry` → `modelChoices` → `thinking-effort` → `provider.ts` 全链路，确认 `reasoning_effort` 真正下发。
- 追踪 `complete` / `unknownCapabilityIds` → 快照落盘 → 离线读取。
- 全仓检索 MiniMax 型号引用；核对台账与验证脚本可执行性。

## 必须修改项

### M1（高）漏报 `complete=false` 的持久化后果

证据：`desktop/main/model-configuration.ts:326`（`unknown.add(id); continue`）→ `:351`（`complete: unknown.size === 0`）→ `desktop/main/model-catalog-repository.ts:30`、`:45`。

事实：把 M2.x 移出静态能力表后，线上若仍回传这些 ID，它们从「已知 TEXT 型号」变成「能力未知」→ 进入 `unknownCapabilityIds` → `complete=false`。后果：刷新时提示「部分型号能力尚未确认」；快照以 `complete=false` 落盘，此后每次离线读取都显示「上次目录含能力尚未确认的型号…」；只要平台继续回传就不会自愈。方案原文只写了第一点。

建议：二选一，须由用户或主代理拍板。(a) 明确接受并写全后果；(b) 沿用仓库既有下线过滤先例（`desktop/shared/builtin-model-catalog.ts:5-7` 的 `tencentRetired` / `anthropicRetired`，在 `model-configuration.ts:325` 于 `classify` 之前过滤），保持 `complete=true`、无持续提示、并阻止旧型号再次保存；此法不写 `shutdownDate`、不按名称猜测、不改 `classify`，但引入「已下线集合」，与方案原「不新增已下线集合」冲突，须先获授权。

### M2（高）验证门可能把「线上没取到 M4」记为通过

证据：`scripts/verify-byok.ts` 的目录行 `ok` 只表示发现成功，报告 `passed` 仅依据各行 `ok`。

建议：验收必须显式断言报告内 `catalogs[minimax/TEXT].models` 含 `MiniMax-M4` 与 `MiniMax-M3.1-Flash`、不含已下线 ID，并记录 `unknownCapabilityIds` 实际内容；不得以脚本 `passed` 单独作为「M4 已出现」的证据。并写明 `--providers=minimax` 仍需提交 6 条 provider 凭据条目（`verify-byok.ts:28`），应用内确认需用户真实 Key，按 `AGENTS.md` 不得进入证据。

### M3（中）MC-01 改法规格不精确，新研究文件 schema 未定义

证据：`tests/unit/builtin-model-catalog.test.ts:14` 现为单一研究记录 + `seed.checkedAt === research.checkedAt`；旧记录 `docs/model-catalog-fix/official-seeds-research.json:12` 也列 `MiniMax-M3`。

建议：选择规则写死为 `record.checkedAt === seed.checkedAt`（相等，非「最新」或「第一条」），候选记录集合在测试中显式列出；新文件 schema 与旧文件一致（`checkedAt/timezone/purpose/providers[]/retirements[]`）；把官方下线证据写入新文件 `retirements[]`（审计链，不违反「不写 shutdownDate」的能力表决定）；不推荐改写已闭合的 2026-10-15 记录。

### M4（中）「缓存路径清空并要求重选」表述不准确

证据：`builtin-model-catalog.ts:10-12`、`:30-33`；`ModelConfigurationDialog.tsx:95`。

事实：M2.x 移出静态表后 `excludedBuiltinModel` 对未知 ID 返回 false，旧快照里的这些 ID 仍会显示、可选中并可保存，直到被实时刷新替换。方案应改为时序描述。

### M5（中）连接测试预算风险未评估

证据：官方 OpenAI SDK 页说明思考 token 计入 `max_tokens` 上限，过小会导致 `finish_reason=length` 且内容为空；`provider-capabilities.ts:84` `testOutputBudget` 无 `maxOutputTokens` 时取 2048。

建议：专项用例与真实验证必须覆盖 M4 / M3.1-Flash 的连接测试，并区分「输出预算截断」与「Key 无权限」；官方未公布最大输出 token，不得补猜测值。

### M6（低-中）`scripts/verify-model-catalog-refresh.mjs` 不适用本轮

证据：`:12` 断言 `win32`；`:19` 来源清单不含 `desktop/shared/provider-capabilities.ts`；夹具只覆盖 DeepSeek。

建议：明确记录本轮不使用该脚本，不得暗示其验证过本轮结论。

### M7（低）调研一处措辞不精确

官方「获取模型列表」示例只有三行（M4 / M3.1-Flash / M3），「去掉前两项后与截图完全一致」不成立；应改为「线上列表按 `created` 倒序，前两项因能力未确认被丢弃，剩余顺序与截图一致」，并保留「真正证明仍需实时目录实测」。

### M8（低）台账应新增修订条目而非改写已闭合记录

证据：`docs/migration-map.json:13`、`docs/requirements-traceability.json:141` 的 `modelCatalogFixRevision`。

建议：新增独立修订键，列 `desktopModules`、`testIds`、`results`，保持 `allRepositoryAcceptancePassed: false`；不改写 2026-10-15 结论。

## 建议项

- S1 `MiniMax-M3` 官方口径不一致：模型列表页列为可用，模型概览页与定价页列入历史模型（定价仍在、享五折）。按用户决定保留 M3，建议在研究记录注明差异。
- S2 `MiniMax-M3.1-Flash-Preview` 当前官方页面已不再列出；保留安全（不出现即不显示），应写明依据日期。
- S3 官方未明确 M4 / M3.1-Flash 的单 Key 授权边界；列出不等于可调用，连接测试仍需实测。
- S4 官方未公布最大输出 token；不设 `maxOutputTokens` 与官方现状一致，不要补猜测值。
- S5 `desktop/shared/provider-model-ids.ts:10` 中腾讯侧的 `minimax-m3` / `minimax-m2.7` / `minimax-m2.5` 属腾讯命名空间，不得随本轮删除。
- S6 根因会随下一个新模型复发（MiniMax 的 OpenAI 兼容列表无模态字段，仓库无声明式来源），建议登记为已知复发风险。
- S7 `npm test` 实为 `tests/unit/*.test.ts` + `tests/integration/*.test.ts`，不含 browser / packaging；质量门应写明「全量＝单元＋集成」。

## 实现与代码审核阶段必须复核

1. 静态表新增项取值：TEXT / 1,000,000 / `["low","medium","high","xhigh","max"]` / `defaultThinking: "max"` / `testEffort: "low"` / 不标 `subscriptionOnly` / 不设 `maxOutputTokens`；不按名称或前缀推断。
2. 静态表删除项：M2.7、M2.7-highspeed、M2.5、M2.5-highspeed、M2.1、M2.1-highspeed、M2，且不写 `shutdownDate`。
3. 保留 `MiniMax-M3`、`MiniMax-M3.1-Flash-Preview`（订阅限定与 notes 不变）、`image-01`；IMAGE 范围不动。
4. 应仍绿的既有断言：`tests/unit/byok-catalog.test.ts:128`（M2.7 档位仍为 `[]`）、`tests/unit/model-catalog-refresh.test.ts:38`（MC-02 minimax / MiniMax-M3）。
5. 必须补的用例：M4 / M3.1-Flash 分类与能力；已下线 ID 不进入候选及其 `unknownCapabilityIds` / `complete` 语义（按 M1 决议）；种子与研究记录一致；思考档位菜单与 `reasoning_effort` 下发；订阅限定语义不变；权威目录不回补种子；M4 / M3.1-Flash 连接测试区分截断与无权限。
6. 种子：MiniMax TEXT = M4 / M3.1-Flash / M3，`source=https://platform.minimax.cn/docs/api-reference/text-openai-api`，`checkedAt=2026-12-08`；其余供应商与原记录不动。
7. MC-01 按 M3 修订后的规格实现。
8. 缓存与快照：`excludedBuiltinModel` 对已移除 ID 的行为、快照 `complete` / `unknownCapabilityIds` 落盘与离线警告文案。
9. 未改文件：`classify`、`modelChoices`、`ModelConfigurationDialog`、刷新与持久化、`model-catalog-repository`、IMAGE 范围、其他供应商。
10. 台账按 M8 新增条目。
11. 真实验证：先跑 `scripts/verify-byok.ts --providers=minimax --catalog-only` 并断言报告内容，再做应用内下拉确认；不得用脚本 `passed` 代替「下拉出现 M4」。

## 实际读取

仓库文件：`AGENTS.md`、`docs/implementation-boundaries.md`、本轮两份文档、`docs/model-catalog-fix/` 的 02/03/04/07 与 `official-seeds-research.json`、两份台账的相关段落、`desktop/shared/builtin-model-catalog.ts`、`provider-capabilities.ts`、`provider-model-ids.ts`、`model-catalog.ts`、`verified-model-seeds.json`、`desktop/main/model-configuration.ts`、`model-catalog-repository.ts`、`desktop/core/settings.ts`、`desktop/service/models.ts`、`src/components/desktop/ModelConfigurationDialog.tsx`、`src/lib/ai/thinking-effort.ts`、`provider.ts`、`provider-family.ts`、`scripts/verify-byok.ts`、`scripts/verify-model-catalog-refresh.mjs`、`tests/unit/builtin-model-catalog.test.ts`、`model-catalog-refresh.test.ts`、`byok-catalog.test.ts`、`model-settings.test.ts`、`tests/integration/byok-sdk.test.ts`。

官方页面（2026-12-08 读取，均可读）：模型调用、OpenAI SDK、获取模型列表（OpenAI / Anthropic）、模型列表、模型发布、定价概览、模型概览、M Plan 概览、llms.txt。

## 追问补充（同一子代理，2026-12-08）

W1 = 调研第 1 条的行号范围偏差（低）：原文引 `desktop/shared/builtin-model-catalog.ts:25-27`，但真正执行「丢弃内置种子」的是 `:28`（`authoritative ? [] : builtinModels(provider, kind)`）。行为描述正确，只是引用范围未覆盖关键行；建议改为 `25-28` 或直接引 `:28`，按建议项处理。审核人说明 W1 是编号管理疏漏，不是新发现，M1–M8 结论不受影响。已按此修订调研。

## 审核后决定（主代理记录，2026-12-08）

- M1：用户选择 (b)——已下线型号改用「已下线精确 ID 集合」在分类前过滤（沿用腾讯先例），不写停用日期。方案已据此定稿：静态能力表仍移除这些 ID，另在 `desktop/shared/builtin-model-catalog.ts` 增加 `minimaxRetired` 精确 ID 集合并在 `excludedBuiltinModel` 过滤。
- M2–M8 与 W1：已按审核意见修订调研与方案。
- 本记录是文档审核与决定记录，不代表实现或线上验证通过；修订后的方案需复审。
