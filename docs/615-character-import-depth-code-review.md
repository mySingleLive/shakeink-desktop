# 615 · 角色大五人格推导与重要角色深度分析 code review 记录

独立子代理审查未提交 diff（2026-12-02）。范围：`desktop/core/novel-import-character-depth.ts`（新）、`novel-import-ai-payload.ts`、`novel-import-semantics.ts`、`desktop/service/novel-import-ai.ts`、`desktop/main/novel-import.ts`，以及 docs/615 列出的测试与金样。依据：方案第 2.1 版（§0/§0b）与用例第 1 版。

结论：**修改后通过**。没有发现高级别问题；场景/物品/世界观路径行为未变。需要先处理 1 个失败用例，并补齐缺失的用例。

## 已运行

| 命令（Node 24，单文件） | 结果 |
|---|---|
| `tests/unit/novel-import-character-depth.test.ts` | 12/12 通过 |
| `tests/unit/novel-import-character-depth-service.test.ts` | 9/9 通过 |
| `tests/unit/novel-import-entity-target.test.ts` | 7/7 通过 |
| `tests/unit/novel-import-character-depth-main.test.ts` | 6/7，**CD-M08b 失败**（连续 3 次，机器负载约 10，全量测试同时在跑） |
| 金样对照：HEAD 源码 + 新 fixture（`git archive` 到 `/tmp/cd615/head`）与当前源码各跑一次 legacy-scene 流程，导出 theme 设置请求载荷 | 两份逐字节相同，哈希 = 新金样 `a5032a49…` |

## 问题

| 级别 | 位置 | 问题 | 建议 |
|---|---|---|---|
| 中 | `tests/unit/novel-import-character-depth-main.test.ts:158-173` | CD-M08b 靠 `setTimeout(secondFailure,200)` 假设兄弟段在 200 ms 内完成第二次失败的后处理并置 `state.failed`。实测在负载下 `this.ai` 返回后的处理（`models()`、运行时记录等）超过 200 ms，第 0 段的重发先于置位发出，请求序列为 `[0,1,2,3,4,5,1重发,0重发]`，断言 `2 !== 1`。把延时改为 3000 ms 后通过，序列为 `[…,1重发]`。实现本身正确，是用例依赖时序。 | 用确定的信号代替定时器：例如像 CD-M08 一样包装 `cancelAi`，等到第 0 段的 operationId 被取消（`state.failed` 置位后同步发出）再让第 0 段抛错；或轮询任务失败状态。不要只加大延时。 |
| 中 | 用例文档 vs 测试 | 以下用例没有实现：**CD-M10**（分段中暂停：在途调用取消，恢复后全部分段重跑）、**CD-M13**（仅资料复制的角色不调用模型、无 bigFive）、**CD-M14**（预算自检：草稿极大时减半后通过；仍不过时报「重要角色汇总超过模型预算」）。`novel-import.ts:1938-1945` 的 `continue`/减半/抛错分支目前没有任何用例覆盖。 | 补三条用例；CD-M14 可以用小 `profile.characters` 加大草稿构造。 |
| 低 | `desktop/main/novel-import.ts:1942` | 汇总自检 `this.requestFits(built.request,{...profile,characters:budgetChars})` 没传模型，也不检查 `assertImportFixedPromptReserve`；其他调用点（`:778`、`:1166`）都传 `s.analysisGrant?.textModel`。原生预算或固定提示预留不够时，不会走减半重试，而是在 `this.ai` 里抛出通用的「导入请求超过模型预算，请继续分批」，与方案 §3.4 的错误文字不一致。 | 传 `s.analysisGrant?.textModel`，并在同一个判断里加 `assertImportFixedPromptReserve(importAiPrompt(...),serializeImportAiPayload(...))`（参照 `:897`）。 |
| 低 | `desktop/main/novel-import.ts:1912` 与 `:2448-2463` | 竞态窗口：`call` 在检查 `state.failed` 之后调用 `this.ai`，而 `track(operationId)` 要等 `this.ai` 内 `await this.options.models()` 等之后才执行。兄弟段在这段时间内失败时，取消循环看不到这次调用；它会完整跑完（重要角色可能要几分钟），结果被丢弃。不影响正确性（重发前会再检查）。 | 在 `track` 回调里检查：`if(state.failed)void this.options.cancelAi(operationId).catch(()=>undefined)`。 |
| 低 | `desktop/main/novel-import.ts:1912-1914`、`:664` | 作者跳过正在分段的任务时，`skip` 只改状态。已在途的分段要等到某一段进入 `call` 的检查点，才会置 `state.failed` 并取消其余分段；如果全部分段都已在途，它们会全部跑完。结果被丢弃，汇总不发，行为符合 §3.7，但会浪费调用。 | 可接受；如要省调用，在 skip 动作里对该任务的在途操作调用 `cancelAi`（需要把任务的 `ops` 登记到控制器上）。 |
| 低 | `desktop/main/novel-import.ts:1876` 与 `desktop/core/novel-import-ai-payload.ts:32,36` | 目录扩展只进了 instruction 里的目录 JSON。数据块里的 `entities` 由 `serializeImportAiPayload` 按「名字出现在 units 中」重新筛选，所以草稿关系指向、但汇总单元里没出现名字的角色不在 `entities` 中。校验用的是完整 `request.entities`，不会误拒，只是两处目录不一致。CD-M03 的断言（`m.instruction.includes(id)`）也没有确认该角色确实不在汇总单元里。 | 记录取舍即可；如要一致，可在载荷 `relevant` 里加入 `entityTarget.drafts` 关系中的 characterId。CD-M03 补一条「汇总单元不含杜衡」的前提断言。 |
| 低 | `desktop/core/novel-import-ai-payload.ts:38`、深度契约 | `chapters` 只保留汇总单元覆盖到的章节，而契约要求「chapterIndex取chapters[].index」并合并草稿的 arcStages。草稿里早期章节的 chapterIndex 在汇总请求的 `chapters` 中可能不存在，模型可能因此丢掉这些阶段。不会校验失败，属于质量风险，E2E CD-E03 能看出来。 | 汇总契约补一句「草稿中的chapterIndex原样沿用」，或在 drafts 请求里带上各段覆盖的全部章节。 |
| 低 | `tests/fixtures/novel-import-prompt-golden.json`、方案 §4、用例 CD-S09 | 文档说金样只变 `analyze/entity/character` 两项，实际变了 10 组（另有 theme/goldenFinger/style/trope 四组设置请求、worldline/narrative/outline 三组线请求和 review 请求，共 8 组的 payload 与 prompt）。已核实原因是 fixture 的角色结果默认带 `bigFive`，后续步骤载荷里的角色 artifact 随之变化：HEAD 源码 + 新 fixture 与当前源码导出的 theme 载荷逐字节相同。不是提示模板回归。场景/物品/世界观 entity 模板不变已由 `novel-import-item-profile.test.ts` IC-04/IE-05 的固定哈希确认。 | 在方案 §4 和用例说明里写明这 8 组变化来自 fixture 数据。 |
| 低 | `tests/unit/novel-import-character-depth-main.test.ts:84-91` | CD-M07 只断言汇总早于最后一个次要角色请求，太弱：即使不分优先级也很可能成立。高优先级出队已由 CD-M07b（纯名额池）覆盖。 | 可改为在名额占满时记录排队顺序，断言汇总先于排队中的全部普通请求。 |

## 审查确认（无问题）

- **非角色类型**：`build` 和 `run` 拆开后，scene/item/world 仍走 `run(build(firstBatch))`。单元选择、目录、`evidenceOptions`、`accept`、`timing`、`entitySchemaFeedback` 参数都与改动前相同。截断提示和 bigFive 提示只在 `kind==='character'` 时加入。世界观通道路径不传 `options`，没有名额、停止和跳过检查。`track` 回调只写局部 `ops`。`next()` 的排序只在角色步骤生效（`depth` 只在 character 时存在）。
- **名额池**（`importCallSlots`）：`acquire` 在 try 之外，被拒绝时不会 release；取得名额后的 halted、skipped、failed 检查都在 try 里，finally 一定释放。调用不会在持有名额时等待另一个名额，所以不会死锁。`fail` 拒绝全部等待者，之后 `acquire` 立即失败，`release` 不再发放名额。容量 31，小于运行时上限 32。
- **跳过与暂停**：跳过抛普通 `Error('清单项目已跳过')`，进入 `failures`，提交时跳过已跳过的任务，步骤不停。停止抛 `stopped()`（AbortError），worker 重新抛出。兄弟段失败时抛出第一个错误，等全部 `allSettled` 后才抛。
- **汇总引用**：`build(units,…)` 按汇总请求自己的 units 重算 `evidenceOptions`；`accept` 用同一批 units 调 `validateImportEvidence`。草稿不提供引文。
- **schema**：`entityTargetSchema` 仍是 `.strict()`。segment/drafts 必须和 depth 一起出现，二者互斥；`index<count`，count 在 2–6；drafts 1–6 份且 segment 不重复；草稿键限定为 `importFactFields('character',2)`；字符串检查 `isWellFormed()`。非角色带 depth 在 `selectedEntityTarget` 里被拒绝。
- **草稿压缩**：`clipDeep` 会截断数组项里的全部字符串，包括 `characterId`。候选 id 是 `c-` 加 16 位十六进制，共 18 字符，最小截断长度 20，不会被截坏。
- **输出上限**：只在 `!structured`、角色 entity、`depth==='major'`、`supportsNativeSceneJsonModel`、容量够用时才传 32768，算法与 `:763` 的场景规则相同。
- **标签**：服务端 v2 标签取 `IMPORT_FIELD_LABELS`，`bigFive` 固定为「性格五维」。主进程 `ENTITY_FIELD_LABELS` 新增的 17 个标签与之一一对应。截断消息与 `src/lib/ai/generate.ts:242` 的原文一致。
- **提示注入边界**：草稿只出现在 `<novel-import-data>` 的 `entityTarget.drafts` 中，契约写明草稿是数据、不是指令（CD-S11 覆盖）。

## 处理结果（主代理）

| 条目 | 处理 |
|---|---|
| 中 CD-M08b 依赖计时 | 改为等待第 0 段被 `cancelAi` 取消的信号后再返回截断结果；去掉 `state.failed` 检查的变异下失败，恢复后通过 |
| 中 CD-M10 缺失 | 已补：分段进行中暂停，6 个在途分段都被取消；恢复后 6 段 + 1 次汇总重新发送 |
| 中 CD-M13 缺失 | 未补。仅复制路径（`novel-import.ts` 中 `!infer||!candidate.sources.includes('body')` 分支）本次未改，沿用已有用例（如 `legacy-formula-and-working-geometry-and-source-only-zero-AI`） |
| 中 CD-M14 缺失 | 未补。草稿上限为预算一半、汇总单元取余量，正常输入到达不了预算失败分支；该分支是防御性检查，用例要构造极端目录才能触发，暂不写 |
| 低 自检不全 | 新增 `mergeFits`：在 `requestFits` 之外，按 `ai()` 的方式生成快照，检查载荷预算与固定提示预留 |
| 低 取消窗口 | `track` 回调里若兄弟段已失败，立即取消该调用 |
| 低 跳过不取消在途分段 | 保留：不发汇总，在途调用结果被丢弃 |
| 低 目录只进 instruction | 保留：校验使用完整 entities，不误拒 |
| 低 汇总 chapters 只含汇总单元 | 保留：草稿中的 chapterIndex 仍是全书索引；E2E 观察克莱恩 arcStages |
| 低 金样 10 组 | 方案 §4 已改写说明原因 |
| 低 CD-M07 偏弱 | 由 CD-M07b 直接测名额池的优先级（去掉优先级的变异下失败） |
