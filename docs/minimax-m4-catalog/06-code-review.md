# MiniMax 目录修复独立代码审核

审核日期：2026-12-08（Asia/Shanghai）。审核角色：独立子代理 `verifier`（只读；未修改文件、未运行测试、未运行 typecheck、未使用真实凭据、未发起付费调用）。范围：本轮实现、测试与文档（清单见「实际读取」）。

## 结论

**有条件通过**。实现与 `02-product.md` 定稿规则逐条一致；7 个已下线精确 ID 在发现、快照读取、快照写入、种子、对话框保存/测试五条路径上均被过滤；腾讯命名空间的 `minimax-*` 未被误伤；未发现按名称/前缀猜测、静态回补线上未返回 ID、改变订阅限定语义或影响其他供应商的情况。测试无恒真断言，MM-12/13/14 的夹具能区分实现前后。条件：M-A（台账待补）与 M-B（文档行号漂移）。本结论是代码审核结论，不代表线上验证通过。

## 必须修改项与处理

- **M-A（中）台账未新增本轮修订键**：两份台账检索 `2026-12-08` / `minimax-m4` 零命中。处理：按方案质量门在验收阶段（07-verification）新增独立修订键，列 `desktopModules`、`testIds`（MM-01…MM-18）与 `results`（MM-16 未执行前写「未执行」），不改写 2026-10-15 结论，`allRepositoryAcceptancePassed` 保持 false。此项在本审核时为待办。
- **M-B（低）文档行号漂移**：`02-product.md` 中 `builtinModels` 的 `:21` 是本轮新增 3 行之前的旧行号；`01-research.md` 的 `:25-28`、`:62-64` 为修复前状态。处理：已改为当前行号（`modelChoices` 自 `:29` 起、`builtinModels` 自 `:24` 起），并在调研的源码节标注「以下为修复前状态」及修复后的位置。

## 建议项与处理

- S-1 MM-11 维护脆性（「恰为两份」与唯一命中在新增研究记录时会误报）：接受为已知维护风险。用例规格经两轮独立审核定稿，不在实现阶段放宽；后续新增研究记录时需同步更新该断言。
- S-2 「retired 与 kind 无关」缺直接断言：计划在全量用例跑完后于 MM-01 补 `excludedBuiltinModel('minimax','IMAGE','MiniMax-M2.7') === true` 并重跑。
- S-3 主进程 `ModelConfigurationService.test()` 与 `ModelRepository.prepareModel()` 不校验 `excludedBuiltinModel`，防线只在渲染层：与腾讯先例同构、非本轮引入，登记为已知残留风险。
- S-4 `.gitignore` 只覆盖 `docs/evidence/`，另有 7 个未忽略的 evidence 目录：既有问题，不在本轮。
- S-5 缺 `04-implementation.md` 与 `06-code-review.md`：已补齐。
- S-6 种子路径的 M4 能力无专项断言：计划在全量用例跑完后于 MM-03 补上下文窗口与五档断言并重跑。

## 逐项核对摘要

- 实现一致性：静态表取值、移除项、保留项、精确 ID 集合、独立 early-return、集合注释、种子、研究记录 schema、MC-01 改法全部符合。
- 规则合规：不按名称猜测、不静态回补、未知能力仍不显示、订阅语义不变、刷新/持久化/迁移未变、其他供应商与 IMAGE 未受影响。
- 路径覆盖：发现（`model-configuration.ts:325` 在 classify 之前）、候选（`modelChoices`）、快照读（仓库 `:31`）、快照写（`:42`）、种子（`builtinModels`）、对话框保存（`:158`）与测试（`test()` 先过 `savedDraft`）均过滤；`offlineCatalog` 不过滤但两个使用点下游再过滤。
- M4 / M3.1-Flash 能力链路：发现 entry 回填静态元数据 → `modelChoices` enrich → 对话框草稿 → 主进程 schema（上限 100,000,000）→ 运行时取 `defaultThinking` → `thinking-effort.ts` 下发 `reasoning_effort` → 连接测试 `testEffort: "low"`；无路径丢失能力。
- 测试质量：无恒真断言；夹具 provider/kind 正确；`complete` 与 `authoritative` 区分；MM-07 在实现收窄为仅 TEXT 时会转红；MM-11 运行时枚举可靠；MC-01 移除的两条断言由 MM-11 以更强形式覆盖；未削弱既有覆盖。
- 文档一致性：取值与代码一致；除 M-B 外无漂移；未把未执行或模拟结果写成通过。
- 安全性：无真实 Key、响应正文或账户数据进入源码/测试/文档；证据文件位于被忽略的 `docs/evidence/`。
- 同步项：除 M-A 外无遗漏；全仓无残留的已移除型号引用。

## 实际读取

实现：`provider-capabilities.ts`、`builtin-model-catalog.ts`、`verified-model-seeds.json`、`provider-model-ids.ts`、`model-catalog.ts`。主进程/渲染层/运行时：`model-configuration.ts`、`model-catalog-repository.ts`、`model-repository.ts`、`desktop/core/settings.ts`、`ModelConfigurationDialog.tsx`、`thinking-effort.ts`、`provider-family.ts`、`provider.ts`。测试：四个用例文件。文档与配置：本轮 01/02/03/05 与研究记录、两份 plan-review、旧研究记录、两份台账（检索）、`.gitignore`。

## 未执行

测试套件、`npm run typecheck`（会写 `tsconfig.tsbuildinfo`）、`git`（本机 git 报 Bad CPU type，结论基于文件系统当前状态而非 diff）。
