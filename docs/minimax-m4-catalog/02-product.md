# 产品规则与技术方案：MiniMax 目录实时反映线上在售模型

前置产物：[调研](01-research.md)、[独立审核](../reviews/2026-12-08-minimax-m4-catalog-plan-review.md)、[复审](../reviews/2026-12-08-minimax-m4-catalog-plan-review-2.md)。本轮不改变已批准的表单布局、单选交互、手动保存、刷新时机、目录持久化与迁移规则。

## 用户指令与决定（2026-12-08）

- 指令：「按方案修复，但不含下线模型，实时查询线上可用模型。」
- 决定一：线上**实测仍返回**这 7 个已下线精确 ID（基线报告 `docs/evidence/byok/real-20261208090238039.json`）；从静态能力表移除这些精确 ID，不写停用日期。
- 决定二：无 API Key 时的内置种子换成当前在售的 MiniMax-M4、MiniMax-M3.1-Flash、MiniMax-M3。
- 决定三（审核 M1 后）：已下线型号改用「已下线精确 ID 集合」在分类前过滤，沿用仓库腾讯先例；不写停用日期、不按名称猜测。

## 用户行为（不变）

1. 无 Key：只显示内置种子（逐条官方来源与核对日期），不宣称「全部模型」。
2. 填入/更新 Key、展开模型列表或点击刷新：实时读取官方目录；分页完整后替换该范围候选并立即持久化。
3. 离线、无 Key、重开对话框与重启：读取最近快照；被移除的型号不被种子或旧配置回插。
4. 能力分类未知的型号不显示为可选项，界面据实说明。
5. 查询失败、取消、迟到结果不覆盖快照。

## 变更

### 1. 静态能力表 `desktop/shared/provider-capabilities.ts`

新增两个精确 ID（不按名称或前缀猜测，不修改 `classify`）：

| ID | 类别 | contextWindow | thinkingLevels | defaultThinking | testEffort | 来源 |
| --- | --- | --- | --- | --- | --- | --- |
| `MiniMax-M4` | TEXT | 1,000,000 | low, medium, high, xhigh, max | max | low | `mini`（OpenAI SDK 官方页） |
| `MiniMax-M3.1-Flash` | TEXT | 1,000,000 | low, medium, high, xhigh, max | max | low | 同上 |

- 不标 `subscriptionOnly`：官方 API 文档把两者列为 API 可用模型。
- 不设 `maxOutputTokens`：官方未公布数值，沿用现有默认预算。
- 移除已下线精确 ID：`MiniMax-M2.7`、`MiniMax-M2.7-highspeed`、`MiniMax-M2.5`、`MiniMax-M2.5-highspeed`、`MiniMax-M2.1`、`MiniMax-M2.1-highspeed`、`MiniMax-M2`；不写 `shutdownDate`。
- 保留 `MiniMax-M3`、`MiniMax-M3.1-Flash-Preview`（订阅限定语义不变）、`image-01`。

### 2. 已下线精确 ID 集合 `desktop/shared/builtin-model-catalog.ts`

沿用同文件 `tencentRetired` / `anthropicRetired` 的既有做法：新增 `minimaxRetired` 集合，成员为上述七个已下线精确 ID（只列精确 ID，不做前缀或家族匹配），并在 `excludedBuiltinModel` 增加 `provider === 'minimax' && minimaxRetired.has(id)` 分支；集合注释写明官方下线通知来源与核对日期。

实现约束（复审指出）：这些 ID 已从静态能力表移除，`officialModel` 返回 undefined，现有结尾 `return !!known && (...)` 会短路；因此新分支必须是**独立的 early-return 或独立 `||` 项**，不能被 `&&` 绑定吞掉。

效果：

- `discoverCatalog` 在 `classify` 之前调用 `excludedBuiltinModel`（`desktop/main/model-configuration.ts:325`），已下线 ID 被直接跳过，不进入 `unknownCapabilityIds`，`complete` 保持 true，不产生持续提示。
- `modelChoices`（`:29` 起）与 `builtinModels`（`:24` 起）对实时目录、缓存快照与种子同样过滤；`ModelCatalogRepository.read`（`:31`）与 `replace`（`:42`）都经过 `modelChoices`，既有快照里的已下线 ID 立即不再显示，新快照不再写入。`offlineCatalog` 本身不过滤，但其两个使用点都在下游再过滤。
- 对话框 `savedDraft`（`:158`）校验 `excludedBuiltinModel`，旧型号不能再被保存；`test()`（`:207`）先过同一校验。主进程 `ModelConfigurationService.test()` 本身不校验 `excludedBuiltinModel`，防线在渲染层——与腾讯先例同构，非本轮引入。

### 3. 内置种子 `desktop/shared/verified-model-seeds.json`

MiniMax TEXT 种子改为 `MiniMax-M4`、`MiniMax-M3.1-Flash`、`MiniMax-M3`，来源 `https://platform.minimax.cn/docs/api-reference/text-openai-api`，`checkedAt` 统一为 `2026-12-08`。种子只在没有权威目录时显示；权威目录存在时 `modelChoices` 丢弃种子，不会把线上未返回的型号补进列表。

### 4. 种子研究记录（按审核 M3、复审 R2 修订）

- 新增 `docs/minimax-m4-catalog/official-seeds-research.json`，schema 与 `docs/model-catalog-fix/official-seeds-research.json` 一致：`checkedAt`、`timezone`、`purpose`、`providers[]`（`provider` / `kind` / `ids` / `sources` / `evidence`）、`retirements[]`（`provider` / `id` / `shutdownDate` / `source` / `note`）。
- `checkedAt` 2026-12-08；`providers[]` **只含一行** minimax TEXT，`ids` 为 M4、M3.1-Flash、M3，`sources` 为上述 OpenAI SDK 官方页，`evidence` 记官方支持模型表与思考深度说明。
- `retirements[]` 记录七个已下线 ID，`shutdownDate` 取正式下线日 `2026-11-18`，`note` 记「2026-10-19 起停止向新用户开放」，`source` 为官方模型列表页下线通知。这是研究记录的审计链，不写入能力表字段。
- `tests/unit/builtin-model-catalog.test.ts` 的 MC-01 调整：
  - 候选记录恰为两个文件：`docs/model-catalog-fix/official-seeds-research.json`（checkedAt 2026-10-15，承载除 MiniMax 外全部供应商种子）与 `docs/minimax-m4-catalog/official-seeds-research.json`（checkedAt 2026-12-08，只承载 minimax TEXT）。
  - 对每条种子，断言 `checkedAt === seed.checkedAt` 的候选记录**有且仅有一条**；在该记录内按 provider/kind 找行，断言 `ids.includes(seed.id)` 且 `sources.includes(seed.source)`。
  - 旧记录内容不改；其他供应商仍绑定 2026-10-15。

### 5. 不做的事

- 不修改 `classify`、`modelChoices`、`ModelConfigurationDialog`、刷新与持久化、迁移与备份。
- 不新增 `shutdownDate` 字段，不按名称或前缀推断类别。
- 不改其他供应商；`desktop/shared/provider-model-ids.ts` 中腾讯侧的 `minimax-m3` / `minimax-m2.7` / `minimax-m2.5` 属腾讯命名空间，不在本轮范围。
- 不改 `MiniMax-M3.1-Flash-Preview` 的订阅限定语义；不改 IMAGE 范围（基线实测 IMAGE 目录为空，属既有行为）。
- 不发起付费调用，不读取真实 Key，不新增 HTTP 监听、默认模型或平台后备。

## 影响与兼容

- 实时目录：线上返回 M4 / M3.1-Flash → 命中静态表 → 进入候选，并带 1M 上下文与五档思考强度；`thinkingEffortOptionsFor` 与 `buildThinkingProviderOptions` 直接读静态表，档位菜单与 `reasoning_effort` 下发随之生效，默认档 max 与官方一致。
- 已下线 ID：实时目录、缓存快照、内置种子三处一致过滤；不进入 `unknownCapabilityIds`，`complete` 不因它们变为 false；旧型号不能再次保存或测试。
- 目录完整性：若线上还返回其他静态表未收录的 ID，它们仍会进入 `unknownCapabilityIds` 并使 `complete=false`。基线实测中 M4 / M3.1-Flash 属此类，本轮修复后消除；其余未知 ID 的行为是既有规则，本轮不改变。
- 旧快照：修复前已落盘的快照带 `complete: false` 与 `unknownCapabilityIds: ["MiniMax-M4", "MiniMax-M3.1-Flash"]`。修复后读取该快照时已下线 ID 不再显示，M4 / M3.1-Flash 也不在其中（需实时刷新才出现），而 `complete: false` 带来的「上次目录含能力尚未确认的型号…」警告会保留到下一次成功刷新覆盖快照。
- 已保存的 M2.5 / M2.7 记录不删除、不改 Key。编辑时该型号不在目录中，按既有规则处理：刷新路径自动替换为下一个可用型号，缓存路径清空并要求重选。
- 连接测试：`testEffort: "low"` 使测试请求带 `reasoning_effort: low`。M4 与 M3.1-Flash 思考不可关闭，思考 token 计入输出上限，默认预算 2048 可能导致 `finish_reason=length` 与空内容，表现为 `OUTPUT_TRUNCATED` / `INVALID_RESPONSE`，须与「Key 无权限」（403 / `ModelNotOpen` → `PERMISSION_DENIED`）区分。官方未公布最大输出 token，不补猜测值。

## 质量门

- 顺序：调研 → 技术方案及独立审核 → 专项用例及独立审核 → 红灯 → TDD 实现 → 独立代码审核 → 全量用例与真实目标系统验证 → 总结。
- 专项用例至少覆盖：M4 / M3.1-Flash 的分类与能力；已下线 ID 在分类前被过滤、不进入 `unknownCapabilityIds`、`complete` 保持 true；缓存快照与实时目录一致过滤；旧型号不能保存；种子集合与研究记录一致（含候选记录唯一性）；思考档位菜单与 `reasoning_effort` 下发；订阅限定型号语义不变；权威目录不回补种子；M4 / M3.1-Flash 连接测试能区分输出截断与无权限；IMAGE 范围与其他供应商不受影响。
- 静态检查：`npm run typecheck`、`npm run typecheck:foundation`。
- 全量用例：`npm test`（= `tests/unit/*.test.ts` + `tests/integration/*.test.ts`，不含 browser / packaging），如实记录既有失败。
- 真实目标系统验证：实现后**重新运行** `scripts/verify-byok.ts --providers=minimax --catalog-only`（需提交 6 条 provider 凭据条目；凭据非回显输入、不落盘；只读目录，不发起模型调用）。既有 17:02 基线报告是修复前证据，**不构成** post-fix 证据。验收不得只看脚本 `passed`：必须在报告 `catalogs` 数组中取 `provider === 'minimax' && kind === 'TEXT'` 的一项，断言其 `models` 含 `MiniMax-M4` 与 `MiniMax-M3.1-Flash`、不含七个已下线 ID，并记录 `unknownCapabilityIds` 与 `complete` 的实际值；再由用户在应用内打开「配置模型」确认下拉出现 M4（Key 不进入证据）。
- 本轮不使用 `scripts/verify-model-catalog-refresh.mjs`：它断言 Windows 平台、夹具只覆盖 DeepSeek，且来源清单不含 `desktop/shared/provider-capabilities.ts`（本轮静态能力表主改文件）；不得用它暗示本轮结论。
- 台账：`docs/requirements-traceability.json` 与 `docs/migration-map.json` 新增本轮独立修订键，不改写 2026-10-15 的既有结论；`allRepositoryAcceptancePassed` 保持 false。

## 已知风险与后续

- 根因会随下一个新模型复发：MiniMax 的 OpenAI 兼容模型列表不含任何模态字段，应用也没有声明式能力来源，合规解只有维护精确 ID 清单。登记为已知复发风险。
- M3 官方口径差异：模型概览页把 MiniMax-M3 归入「历史模型」，而模型列表页、模型调用指南与 OpenAI SDK 页仍列为在售，定价页也仍有 M3（永久五折）。本轮按在售保留。
- `MiniMax-M3.1-Flash-Preview` 在当前官方页面已不再列出，其订阅限定语义沿用 2026-10-07 期证据；保留不影响（不出现即不显示）。
- 官方未明确 M4 / M3.1-Flash 的单 Key 授权边界：列出不等于当前 Key 可调用，连接测试仍需实测。
- 基线实测显示 minimax IMAGE 目录为空（线上 `/v1/models` 未返回 `image-01`）。这是既有行为，不在本轮范围，登记为后续待查。
