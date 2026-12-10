# MiniMax 目录修复专项测试用例

前置产物：[调研](01-research.md)、[技术方案](02-product.md)、[独立审核](../reviews/2026-12-08-minimax-m4-catalog-plan-review.md)、[复审](../reviews/2026-12-08-minimax-m4-catalog-plan-review-2.md)、[用例审核](05-test-review.md)。本轮只执行下列专项；公开夹具只用于验证协议与状态行为，不作为供应商真实可调用证据。修复前基线报告 `docs/evidence/byok/real-20261208090238039.json` 不作为任何用例的通过证据。

## 范围与前置

- 范围：MiniMax 供应商的目录元数据（静态能力表、已下线精确 ID 集合、内置种子、种子研究记录）及其在发现、快照、对话框中的行为。
- 不在本轮：`classify`、`modelChoices`、对话框布局与刷新时机、持久化与迁移、其他供应商、IMAGE 范围的行为变更（仅做回归）。
- 七个已下线精确 ID（下称 retired）：`MiniMax-M2.7`、`MiniMax-M2.7-highspeed`、`MiniMax-M2.5`、`MiniMax-M2.5-highspeed`、`MiniMax-M2.1`、`MiniMax-M2.1-highspeed`、`MiniMax-M2`。
- 新增精确 ID：`MiniMax-M4`、`MiniMax-M3.1-Flash`。
- 语义约定：`complete` 表示能力分类完整（`unknownCapabilityIds` 为空），`authoritative` 表示传输与分页完整；`authoritative` 在 `CatalogResult` 中是可选字段，按 `(actual as CatalogResult & { authoritative?: boolean }).authoritative` 读取。
- 集合比较一律排序后比较，不依赖 `models` 的插入顺序，除非用例显式固定行序。
- 夹具约定：除显式说明 IMAGE 的用例外，所有 minimax 夹具的 `provider` 固定为 `'minimax'`、`kind` 固定为 `'TEXT'`；`modelChoices` 要求 `catalog.provider === provider && catalog.kind === kind` 才采用目录条目，夹具写错会退化为种子回落而假绿。组件定向用例中被编辑的模型固定为 `{ provider: 'minimax', protocol: 'openai', endpoint: 'https://api.minimax.cn/v1', kind: 'TEXT', modelId: <某个 retired ID> }`。
- 实现前提（MM-07、MM-16 依赖）：retired 排除分支与 `kind` 无关（与 `02-product.md` §2 一致）。

## 用例

| ID | 落点文件 | 步骤 / 覆盖 | 预期 | 层次 |
| --- | --- | --- | --- | --- |
| MM-01 | `tests/unit/builtin-model-catalog.test.ts` | `excludedBuiltinModel('minimax','TEXT',id)` 逐个调用 7 个 retired；负例（kind=TEXT）：`MiniMax-M3`、`MiniMax-M4`、`MiniMax-M3.1-Flash`、`MiniMax-M3.1-Flash-Preview`、`MiniMax-M2.7-preview`、`minimax-m2.7`；kind 隔离：`('minimax','IMAGE','image-01')` 与 `('minimax','TEXT','image-01')`；跨供应商：`('tencent','TEXT','minimax-m2.7')` | 7 个 retired 全为 true（静态表已移除后仍为 true，证明分支独立于 `!!known &&` 短路）；TEXT 负例全为 false；`('minimax','IMAGE','image-01') === false`、`('minimax','TEXT','image-01') === true`（kind 不符的既有语义）；腾讯命名空间 `minimax-m2.7` 仍为 false | 单元 |
| MM-02 | `tests/unit/model-catalog-refresh.test.ts` | `discover` 夹具（provider minimax、kind TEXT）返回 `{data:[{id:'MiniMax-M4'},{id:'MiniMax-M3.1-Flash'},{id:'MiniMax-M3'},…7 个 retired]}` | `models` 的 ID 集合恰为 {M3, M3.1-Flash, M4}；`complete === true`；`unknownCapabilityIds` 为 `[]`；`warnings` 不含全文「目录含尚未确认输出能力的型号，未按名称猜测分类；当前分类目录不完整」；`authoritative === true` | 单元 / 协议 |
| MM-03 | `tests/unit/builtin-model-catalog.test.ts` | `builtinModels('minimax','TEXT')` | ID 集合恰为 {M3, M3.1-Flash, M4}；每项 `permission === 'unknown'`、`source` 以 `https://` 开头；不含 `MiniMax-M3.1-Flash-Preview`；本条只证明种子集合已更新，retired 的排除由 MM-04 / MM-05 证明 | 单元 |
| MM-04 | `tests/unit/builtin-model-catalog.test.ts` | 夹具 `provider='minimax'`、`kind='TEXT'`。路径一：权威目录（`authoritative: true, complete: true`）含 retired 条目与 M4 条目；路径二：非权威目录（`complete: false`，未设 `authoritative`）含 retired 条目与 M4 条目 | 路径一 `modelChoices` 只保留 M4（种子被丢弃）；路径二为种子 ∪ 未被排除的目录项，ID 集合为 {M3, M3.1-Flash, M4}；两条路径都不含 retired | 单元 |
| MM-05 | `tests/unit/model-catalog-refresh.test.ts` | (a) `ModelCatalogRepository.replace`（scope 为 minimax/TEXT/openai/`https://api.minimax.cn/v1`）写入含 retired 条目的目录后 `read` 并读文件字节；(b) 手写快照文件再 `read`：信封 `{schemaVersion:1, revision:<非负安全整数>, value:[快照]}`；快照对象必含 `{scope, checkedAt, models, complete, unknownCapabilityIds}`，`checkedAt` 为含时区的 ISO 8601 datetime，`complete` 为 boolean，`unknownCapabilityIds` 为字符串数组；`scope` 与条目均为严格 schema（不得多余键）；条目必含 `kind` 且等于 `scope.kind`、`permission` 为字面量 `"unknown"`、`id`/`name` ≤200、`source` 非空 | (a) `read` 返回的 `models` 不含 retired；文件字节 `includes('MiniMax-M2.7') === false`，且不含 Key、草稿、`listed-unverified`；(b) 三种结果分别断言：scope 匹配 → 读到被过滤的列表（不含 retired）；scope 不匹配 → `read` 返回 `null`；文件不合规 → `read` 抛 `CATALOG_READ_FAILED` | 真实文件系统 |
| MM-06 | `tests/unit/builtin-model-catalog.test.ts` | 夹具 `provider='minimax'`、`kind='TEXT'`。前半（现状记录）：`offlineCatalog(目录含 retired 条目)` 直接输出；后半：`modelChoices('minimax','TEXT', offlineCatalog(目录))` | 前半：`models` 仍含 retired（`offlineCatalog` 本身不过滤；此断言实现前后皆绿）；后半：输出不含 retired（红灯） | 单元 |
| MM-07 | `tests/unit/model-catalog-refresh.test.ts` | `excludedBuiltinModel('minimax','IMAGE','image-01')`；IMAGE `discover` 夹具返回 `[{id:'image-01'}, …7 个 retired]` | `('minimax','IMAGE','image-01') === false`；`models` 的 ID 集合恰为 {image-01}；`complete === true`；`unknownCapabilityIds` 为 `[]`；无「尚未确认输出能力」警告。本条是**修复后护栏**（修复前即绿，因为 retired 的 kind 为 TEXT，本就被 kind 不符提前剔除）：它要求 retired 排除分支与 `kind` 无关——若实现把分支收窄为仅 TEXT，retired 会落入 `unknownCapabilityIds` 并使 `complete=false`，本条转红 | 单元 / 协议 |
| MM-08 | `tests/unit/builtin-model-catalog.test.ts` | `officialModel('minimax', id)` 逐项断言 M4 与 M3.1-Flash；再断言 7 个 retired | M4 / M3.1-Flash：`kind === 'TEXT'`、`contextWindow === 1_000_000`、`thinkingLevels` 深等于 `['low','medium','high','xhigh','max']`、`defaultThinking === 'max'`、`testEffort === 'low'`、`source === 'https://platform.minimax.cn/docs/api-reference/text-openai-api'`、`subscriptionOnly === undefined`、`maxOutputTokens === undefined`、`shutdownDate === undefined`、`notes === undefined`；7 个 retired 全部 `=== undefined` | 单元 |
| MM-09 | `tests/unit/model-catalog-refresh.test.ts` | `discover` 夹具（minimax/TEXT）只返回 `[{id:'MiniMax-M4'},{id:'MiniMax-M3.1-Flash'},{id:'MiniMax-M3'}]` | `models` 的 ID 集合恰为三者；M4 与 M3.1-Flash 的 `contextWindow === 1_000_000`、五档 `thinkingLevels`、`defaultThinking === 'max'`、`permission === 'listed-unverified'`；M3 的 `contextWindow === 1_000_000` 且 `thinkingLevels === undefined`（M3 现状即 1,000,000，不得改成 204800）；`complete === true`；`unknownCapabilityIds` 为 `[]` | 单元 / 协议 |
| MM-10 | `tests/unit/byok-catalog.test.ts` | `thinkingEffortOptionsFor`、`buildThinkingProviderOptions`（必须传第三参 modelId）、`isValidThinkingEffort`，provider 均为 `minimax` | M4 与 M3.1-Flash 的档位 values 为 `['low','medium','high','xhigh','max']`、labels 为 `['低','中','高','更高','最高']`；`buildThinkingProviderOptions('minimax','low','MiniMax-M4')` 深等于 `{ openai: { reasoningEffort: 'low' } }`；`('minimax','none','MiniMax-M4')` 为 `undefined`；`isValidThinkingEffort('minimax','MiniMax-M4','max') === true`、`('minimax','MiniMax-M4','none') === false`；`thinkingEffortOptionsFor('minimax','MiniMax-M3')` 与 `('minimax','MiniMax-M2.7')` 均为 `[]` | 单元 |
| MM-11 | `tests/unit/builtin-model-catalog.test.ts` | 运行时枚举 `docs/**/official-seeds-research.json`（`node:fs` 递归读取，不用静态 import）；对 `verified-model-seeds.json` 每条种子做匹配。**本用例取代 MC-01 中基于静态 import 的「种子 ↔ 研究记录」断言**（MC-01 的 `seed.checkedAt === research.checkedAt` 与 `verified.ids.includes(seed.id)` 两条删除，其余断言保留：zai 为空、deepseek 种子、tencent 不含退役） | 枚举集合恰为 {model-catalog-fix, minimax-m4-catalog} 两份（新文件缺失时给出受控失败，不得整文件加载失败）；旧记录与其余供应商种子的 `checkedAt` 为 `'2026-10-15'`，新记录与 minimax 三条种子的 `checkedAt` 为 `'2026-12-08'`；每条种子 `records.filter(r => r.checkedAt === seed.checkedAt)` 长度 === 1；MiniMax 三条种子命中新文件，其余供应商命中旧文件；命中记录内按 provider/kind 找行，`ids.includes(seed.id)` 且 `sources.includes(seed.source)`；两份记录顶层 key 集合一致（`checkedAt/timezone/purpose/providers/retirements`，不要求 `retirements` 行级字段一致）；新记录 `providers` 只含 minimax TEXT 一行，`ids` 恰为 M4 / M3.1-Flash / M3，`sources` 含官方 OpenAI SDK 页；新记录 `retirements` 恰 7 条，provider 为 minimax，`shutdownDate === '2026-11-18'`，`source` 为官方模型列表页，`note` 含「2026-10-19」；旧记录 minimax 行（含已下线的 `MiniMax-M2.7`）不再被任何种子匹配，作为已知审计链不一致写入证据 | 静态契约 / 研究审核 |
| MM-12 | `tests/unit/model-settings.test.ts` | 组件定向（`configuration` 辅助）：被编辑模型为 minimax/TEXT/openai/`https://api.minimax.cn/v1`、`modelId` 为某个 retired ID；缓存读取 `read` 返回的目录（`provider='minimax'`、`kind='TEXT'`）**含** retired 条目与 M4 条目（模拟修复前落盘的旧快照） | 选项中不出现 retired；草稿型号与能力被清空，出现 `role="status"` 提示「原选型号已不在当前目录中，请重新选择可用模型。」；保存与测试均被阻止（无写入、无测试请求） | 真实组件定向 |
| MM-13 | `tests/unit/model-settings.test.ts` | 组件定向：被编辑模型同上（minimax/TEXT/`https://api.minimax.cn/v1`，`modelId` 为 retired ID）；点击「刷新模型列表」；`discover` 返回的权威目录（`provider='minimax'`、`kind='TEXT'`）**含** retired 条目，行序固定为 [M4, M3.1-Flash, M3, …7 个 retired] | 刷新后选项不含 retired；已选 retired 被自动替换为目录中第一个可用且未被已添加模型占用的型号（按固定行序即 `MiniMax-M4`），并出现 `role="status"` 提示「原选型号已不在当前目录中，已替换为下一个可用模型。」；retired 不被复活 | 真实组件定向 |
| MM-14 | `tests/unit/model-settings.test.ts` | 组件定向：minimax 权威目录（`provider='minimax'`、`kind='TEXT'`）含 retired 条目与 M4 条目，且**不含** M3.1-Flash 与 M3 | 选项只来自权威目录：含 M4、不含 retired、不回补种子（不出现 M3.1-Flash 与 M3）；缓存加载期间选项为空。其中「不回补种子」与「加载期为空」属回归（与 MC-03 / MC-10 重复），retired 剔除为本轮判别点 | 真实组件定向 |
| MM-15 | `tests/unit/byok-catalog.test.ts` | `invoke` 使用 modelId `MiniMax-M4`（与既有 M3 覆盖区分）；夹具 A 返回 `{choices:[{finish_reason:'length', message:{content:''}}]}`（必须同时给 `finish_reason: 'length'` 与空 content）；夹具 B 返回 403 或 `{error:{code:'ModelNotOpen'}}`；抓取请求体 | A：`result.ok === false` 且 `code === 'OUTPUT_TRUNCATED'`（截断判定先于空内容判定）；B：`ok === false` 且 `code === 'PERMISSION_DENIED'`；请求路径为 `/v1/chat/completions`；请求体 `model === 'MiniMax-M4'`、`reasoning_effort === 'low'`、`max_completion_tokens === 2048`，且不含 `max_tokens` 与 `max_output_tokens` 键；`officialModel('minimax','MiniMax-M4')?.maxOutputTokens === undefined` | 单元 / 协议 |
| MM-16 | 用户执行 | 实现后重新运行 `scripts/verify-byok.ts --providers=minimax --catalog-only`（6 条 provider 凭据条目，非回显输入、不落盘、只读目录、不发起模型调用）；引用**新生成**报告的路径与生成时间（与基线 `real-20261208090238039.json` 区分）；再由用户在应用内打开「配置模型」 | 报告 `catalogs` 中 `provider === 'minimax' && kind === 'TEXT'` 一项：`models` 含 M4 与 M3.1-Flash、不含 7 个 retired、`complete === true`、`unknownCapabilityIds` 为空（若非空说明平台新增未收录 ID，属复发风险，如实记录，不记为本轮失败）；`kind === 'IMAGE'` 一项：`models` 仍为空（线上不返回 `image-01`，既有行为），`complete === true`、`unknownCapabilityIds` 为空（基线为 false 且含两项未知 ID，这是本轮预期变化，不得记为回归；该期望成立的前提是 retired 排除分支与 `kind` 无关）；应用内下拉出现 M4；不得以脚本 `passed` 或基线报告充当证据；不使用 `scripts/verify-model-catalog-refresh.mjs` | 真实目标系统（用户执行） |
| MM-17 | `tests/unit/builtin-model-catalog.test.ts` | `officialModel('minimax','MiniMax-M3.1-Flash-Preview')`；`thinkingEffortOptionsFor`；`modelChoices('minimax','TEXT', 含该 ID 且 `available` 未置 true 的目录)`；`offlineCatalog` 后再 `modelChoices` | `subscriptionOnly === true`、`notes` 深等于 `['仅通过 M Plan 订阅或官方 Code 提供，普通 API Key 不支持']`、`contextWindow === 1_000_000`、五档 `thinkingLevels`、`defaultThinking === 'max'`、`testEffort === 'low'`；档位仍为五档；普通 Key 目录下不出现在候选；离线快照后仍不出现（授权不随快照传递） | 单元（回归 + 静态取值） |
| MM-18 | `tests/unit/builtin-model-catalog.test.ts` | `excludedBuiltinModel` 对腾讯 `qwen3.5-flash` / `qwen3.5-plus`、Anthropic `claude-3-5-sonnet-20241022`、腾讯命名空间 `minimax-m2.7` / `minimax-m3`；`builtinModels('deepseek','TEXT')`、`('zai','TEXT')` | 前两者仍为 true；腾讯命名空间两个 `minimax-*` 仍为 false；deepseek 种子 ID 仍为 `['deepseek-flash','deepseek-v4-pro']`；zai 种子仍为空 | 单元（回归） |

## 执行命令

- 先切换到仓库要求的解释器：`nvm use`（`.nvmrc` 为 24；`package.json` 要求 `node >=24 <25`）。本机默认 `node` 为 20 时必须显式切换，否则与引擎约束不符。
- 红灯 / 绿灯（本轮专项）：`node --import tsx --test --test-name-pattern="MM-|MC-" tests/unit/builtin-model-catalog.test.ts tests/unit/model-catalog-refresh.test.ts tests/unit/byok-catalog.test.ts tests/unit/model-settings.test.ts`。注意 MM-11 取代了 MC-01 的两条种子↔研究记录断言，执行时不应再出现 MC-01 的这两条红灯。
- 类型检查：`npm run typecheck`、`npm run typecheck:foundation`（静态检查，不替代用例）。
- 全量用例：`npm test`（= `tests/unit/*.test.ts` + `tests/integration/*.test.ts`，不含 browser / packaging），如实记录既有失败与本轮新增失败。
- 真实目标系统验证：MM-16 由用户执行；未执行前不得宣称线上行为已验证。
- 证据须记录实际解释器版本、每条用例的落点文件与红灯分类。

## 红灯预期

| 类别 | 用例 |
| --- | --- |
| 应红（行为红灯） | MM-01、MM-02、MM-03、MM-04、MM-05、MM-06 后半、MM-08、MM-09、MM-10、MM-12、MM-13、MM-14 的 retired 剔除部分、MM-15 |
| 前后皆绿（特征化 / 回归 / 修复后护栏，不计红灯） | MM-06 前半、MM-07 全部（IMAGE 发现部分为修复后护栏）、MM-14 的「不回补种子」与「加载期为空」、MM-17、MM-18 |
| 夹具 / 文件缺失类（单独记录，不混行为红灯） | MM-11——新研究文件 `docs/minimax-m4-catalog/official-seeds-research.json` 尚未就位时，本条的失败原因就是文件缺失；文件就位后才计入行为断言的红灯。另有任何因漏传实参、夹具 provider/kind 写错等用例缺陷导致的失败，不得记为红灯 |

实际红灯清单以执行结果为准，不预设。

## 实现后预期变化（不得记为回归）

- minimax IMAGE 目录条目：`complete` 由 false 变 true、`unknownCapabilityIds` 由 `["MiniMax-M4","MiniMax-M3.1-Flash"]` 变空；`models` 仍为空属既有行为。
- 旧研究记录 `docs/model-catalog-fix/official-seeds-research.json` 的 minimax 行仍列已下线的 `MiniMax-M2.7`（方案「旧记录内容不改」）；这是已知审计链不一致，写入证据而非留白。

## 证据要求

记录命令、用例通过数、红灯原因与分类、文件路径、解释器版本与独立审核结论；不保存真实 Key、响应正文或账户数据。公开夹具只证明协议与状态行为；真实目标系统验证单独报告，未执行项明确标注。更新 `docs/requirements-traceability.json` 与 `docs/migration-map.json` 的本轮修订键，不改写 2026-10-15 的既有结论。
