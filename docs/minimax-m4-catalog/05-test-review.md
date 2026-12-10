# MiniMax 目录专项用例独立审核

审核日期：2026-12-08（Asia/Shanghai）。审核角色：独立子代理 `verifier`（只读；未修改文件、未运行测试套件、未使用真实凭据、未发起付费调用）。范围：`docs/minimax-m4-catalog/03-test-cases.md`（MM-01～MM-16）。

## 结论

**需修订（不可直接进入 TDD）**。覆盖度基本达标：复审 A–F 清单 30 项与方案质量门 11 项均已映射到用例 ID；但存在 4 项高严重度可执行性/判定缺陷与 4 项中严重度覆盖缺口——其中 MM-01 在正确实现下必然失败，MM-12、MM-13 在未实现时也会通过（假绿），MM-11 的「恰为两个文件」不可判定。须修订后重审。本结论是用例文档审核结论，不代表实现、测试执行或线上验证通过。

## 高严重度

- **MM-01 期望值写错**：文档把 `image-01` 归入「其余全部为 false」，但按 `builtin-model-catalog.ts:12` 的 `!!known && (known.kind !== kind || …)`，`('minimax','TEXT','image-01')` 因 kind 不符返回 **true**。审核在当前代码上实测：7 个 retired 为 false、M3 与 M3.1-Flash-Preview 为 false、`MiniMax-M2.7-preview` 与 `minimax-m2.7` 为 false、`image-01` 为 true（kind=TEXT）/ false（kind=IMAGE）。须把 `image-01` 单列为 kind 隔离断言，并补腾讯命名空间 `minimax-m2.7` 的跨供应商负例。
- **MM-05 手写快照规格缺失**：`VersionedStore` 要求 `{schemaVersion:1, revision:N, value:[…]}` 信封；`entrySchema` 为 `.strict()` 且 `permission` 必须是字面量 `"unknown"`、`source` 必填；`read` 靠 `scopeKey` 精确匹配，endpoint 不一致返回 `null`。缺这些规格会以错误原因失败。另须补「落盘字节不含 retired ID 文本」断言。
- **MM-11 不可判定**：现有 MC-01 用静态 import，新研究文件不存在时会让整个测试文件加载失败；「候选记录恰为两个文件」若用 import 列表则是恒真构造。须改为运行时枚举 `docs/**/official-seeds-research.json`、断言枚举集合、受控失败，并补「MiniMax 种子命中新文件、其余命中旧文件」与「顶层 key 集合一致（不要求 retirements 行级字段一致，旧记录部分行无 `note`）」；旧记录 minimax 行仍列已下线的 `MiniMax-M2.7`，属已知审计链不一致，应写入证据。
- **MM-12 / MM-13 假绿**：夹具写成「目录不含 retired」，实现前也会全绿（目录里没有该 ID 时 `reconcileSelection` 本就会清空/替换）。须改为缓存与刷新目录**都含** retired 条目（基线报告证实线上仍回传），并固定目录行序、写明期望替换的具体 ID。

## 中严重度

- **MM-10** `buildThinkingProviderOptions(provider, effort, modelId?)` 的 minimax 分支依赖第三参 `modelId`，漏传恒返回 `undefined`；须写明三参调用、断言 labels，并补 `isValidThinkingEffort`。
- **MM-14** 与既有用例重复（`model-catalog-refresh.test.ts:28-31` MC-03、`model-settings.test.ts:270-279` MC-10），实现前后皆绿；须改写为 minimax 权威目录含 retired 的判别用例，或标注为回归。
- **MM-16** 只要求「记录实际值」，验收不可判定；须给出期望值（TEXT：`complete === true`、`unknownCapabilityIds` 为空；IMAGE：`models` 仍为空但 `complete` 由 false 变 true、未知 ID 清空，属本轮预期变化不得记为回归），并要求引用新生成报告的路径与时间。
- **MM-02 / MM-03 / MM-09** 须写成集合相等（排序比较）、写全警告文案、`authoritative` 按可选字段读取，并显式区分 `complete`（分类完整）与 `authoritative`（传输完整）。

## 建议新增

- **MM-17** 订阅限定型号语义不变（`MiniMax-M3.1-Flash-Preview` 的 `subscriptionOnly`、notes、档位、离线快照去授权）。
- **MM-18** 其他供应商不受影响（腾讯 `qwen3.5-flash` / `qwen3.5-plus`、Anthropic 退役 ID 仍被排除；腾讯命名空间 `minimax-m2.7` / `minimax-m3` 不被误伤；deepseek / zai 种子不变）。
- IMAGE 条目的 post-fix 期望并入 MM-16。

## 执行与红灯预期修正

- 建议在用例表增加「落点文件」列；证据须记录实际解释器版本（`package.json` 要求 `node >=24 <25`）。
- 红灯预期应改为逐条分类：应红（行为）、前后皆绿（特征化/回归）、夹具或文件缺失类（单独记录，不混行为红灯）。
- 须显式声明两条实现后预期变化：IMAGE 条目 `complete` 由 false 变 true、未知 ID 清空；旧研究记录仍列已下线的 `MiniMax-M2.7`。

## 审核中的唯一代码求值

审核用 `node --import tsx --eval` 导入 `desktop/shared/builtin-model-catalog.ts` 并直接调用纯函数 `excludedBuiltinModel`（无网络、无凭据、无写操作）以验证 MM-01 的 `image-01` 期望；该求值在 Node v20.20.2 下进行（仓库要求 `>=24 <25`），所观测值是纯函数字面量语义，正式证据须在 Node 24 上重跑。

## 实际读取

文档：本轮三份文档与两份审核记录、`docs/model-catalog-fix/03-test-cases.md` 与 `official-seeds-research.json`。源码：`builtin-model-catalog.ts`、`provider-capabilities.ts`、`verified-model-seeds.json`、`model-catalog.ts`、`provider-model-ids.ts`、`model-configuration.ts`、`model-catalog-repository.ts`、`versioned-store.ts`、`model-authorization.ts`、`thinking-effort.ts`、`provider-family.ts`、`provider.ts`、`ModelConfigurationDialog.tsx`。测试：`builtin-model-catalog.test.ts`、`model-catalog-refresh.test.ts`、`byok-catalog.test.ts`、`model-settings.test.ts`。脚本与证据：`scripts/verify-byok.ts`、基线报告、`package.json`。结构核查：`tests/unit`、`tests/integration`、`tests/browser`（81 个）、`tests/packaging`（6 个）、`docs/**/official-seeds-research.json`（现仅 1 份）、两份台账相关段落。

## 第二轮复审（2026-12-08，同一独立子代理）

结论：**仍需修订**，但范围已收敛——没有任何一条用例在正确实现下必然失败，也没有期望值与源码语义矛盾；剩余均为规格补全与标签修正（F1–F9）。上一轮 4 项高严重度中 3 项完全关闭、MM-05 部分关闭。

- F1（中）MM-05(b) 手写快照规格仍不完整：`snapshotSchema` 还要求 `checkedAt`（`z.iso.datetime()`）、`complete`（boolean）、`unknownCapabilityIds`（数组），`scope` 与条目均 `.strict()`，条目必含 `kind` 且须等于 `scope.kind`；并且存在第三种结果——文件不合规时 `read` 抛 `CATALOG_READ_FAILED`。审核用 Node 24.18.0 只读探针实测确认。
- F2（中）MM-07 的 IMAGE 发现部分修复前即全绿（retired 的 kind 为 TEXT，本就被 kind 不符提前剔除），应归为「修复后护栏」而非应红；其价值是守住「retired 排除分支与 kind 无关」。
- F3（中）MM-04、MM-06、MM-12、MM-13、MM-14 未钉死夹具 provider/kind：`modelChoices` 要求 `catalog.provider === provider && catalog.kind === kind`，写错会退化为种子回落而假绿或错误原因失败；组件用例若复用既有 `mcCatalog`（provider 硬编码 deepseek）会测错路径。
- F4（中）MM-11 与同文件既有 MC-01 的替代关系未写明：修复后 MC-01 的两条种子↔研究记录断言必然失败，执行命令会同时跑到。
- F5（低）MM-15 的 `officialModel(...).maxOutputTokens` 在 strict 模式下是类型错误、修复前是 TypeError，应写 `?.`。
- F6（低）MM-16 与 MM-07 的 IMAGE 期望依赖「retired 排除分支与 kind 无关」，须显式写明。
- F7（低）措辞：MM-11 钉死两个 `checkedAt` 字面量；MM-17 的 notes 钉成具体文案；MM-13 的替换提示钉成具体文案。
- F8（低）红灯分类表中 MM-11 同时出现在两类；新研究文件就位前只计入「夹具/文件缺失类」。
- F9（低）执行环境须显式 `nvm use`（`.nvmrc`=24），本机默认 node 为 20。

审核的只读求值（Node 24.18.0，`node --import tsx --eval`，无网络、无凭据、无付费调用、未运行测试套件；临时文件仅在 `os.tmpdir()` 且已删除）确认：`excludedBuiltinModel` 与 `modelChoices` 的现状值、`discover` 的 TEXT/IMAGE 现状结果、`ModelCatalogRepository.replace/read` 的落盘字节与手写快照各 schema 组合。

## 主代理处理记录（2026-12-08）

第一轮：MM-01、MM-05、MM-10、MM-11、MM-12、MM-13、MM-14、MM-16 及 MM-02/03/04/06/07/08/09/15 的表述已按审核意见修订；新增 MM-17、MM-18，IMAGE post-fix 期望并入 MM-16；执行命令补落点文件与 Node 版本；红灯预期改为分类表。调研第 6 条把 M3 上下文误写为 204800，已改为 1,000,000。

第二轮：F1–F9 全部修订入用例文档（MM-05 快照规格与三种结果、MM-07 归类为修复后护栏、夹具 provider/kind/endpoint 全局约定、MM-11 取代 MC-01 两条断言、MM-15 `?.`、MM-16/MM-07 显式依赖、措辞钉死、红灯分类表修正、`nvm use`）。两轮审核均为文档级；本轮修订为文字与规格补全，未再发起第三轮文档审核，其与实现的一致性由后续独立代码审核复核。
