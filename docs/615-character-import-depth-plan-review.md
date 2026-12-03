# 615 导入作品：角色大五人格与重要角色深度分析 技术方案 · 独立审核

审核对象：`docs/615-character-import-depth-plan.md`（依据 `docs/615-character-import-depth-research.md`）。逐条对照源文件核实，没有运行真实模型，也没有修改任何源文件或测试。

## 发现

1. **高：角色 entity 请求没有显式输出上限，DeepSeek 默认约 8192 token 截断；按方案写全字段的主角资料和汇总很可能每次都「模型输出未完整结束」。**
   - 只有结构化场景请求会设置 `maxOutputTokens:32768`（`desktop/service/novel-import-ai.ts:758-759`），角色 entity 走 `generateJSON` 时不带上限（`:841`），`src/lib/ai/generate.ts:112` 未提供就省略。docs/276 已实测 DeepSeek 在 `output=8192`、约 12,500 字符处截断。
   - 方案 §2.1 给出的字段长度上限合计：backstory/growthArc 各 5000，personality 等 7 项各 2000，再加 arcStages（最多 50 项、每项 description 2000）、relationships（50 项×500），远超 12,500 字符。§3.5 的深度契约又要求「填全全部角色字段」。汇总请求还要合并 6 份草稿，输出最长。
   - 截断后主进程不会补发：`entitySchemaFeedback` 只对 scene/world 识别「模型输出未完整结束」（`desktop/main/novel-import.ts:188`，`allowScene`），角色服务端抛错时 `received=false`、`feedback` 为空，直接失败（`:1866`）。方案 §5 写的「走现有纠错/重试」对角色不成立。
   - 修复：方案里加一条，`depth==='major'` 的角色请求（单次、分段、汇总）按 docs/276 的做法，在容量允许时显式设置输出上限（至少 32768）；并把字段长度上限写成「目标长度」而不是鼓励写满。单元测试捕获 SDK 出站 `maxOutputTokens`；E2E 记录克莱恩各请求的 `finishReason` 和输出 token 数。

2. **高：5 分钟目标没有给出可行的关键路径估算，方案只写「超时如实报告」。**
   - docs/246 的硬指标是全书（1402 章）所有角色导入 ≤300 秒，从第 6 步授权起算。方案和调研只估了第一卷。
   - 克莱恩的关键路径是「最慢一段 + 汇总」，两步都是长输出（见第 1 条），每步还可能各有一次服务内纠错和一次主进程重发。按 DeepSeek 非思考模式每秒几十 token，8K–32K 输出单步就可能 2–8 分钟，串行两步加纠错很容易超过 5 分钟，「重要角色先开始」不能缩短这条路径。
   - 全书规模下（docs/276：5589 单元），4% 阈值约 224 单元，命中超过一批的配角数量和分段调用数都没有估算。分段调用和普通角色共用 31 路，会推迟所有次要角色。
   - 修复：方案补全书估算（重要角色数、分段数、总调用数、关键路径），并在实现前请用户确认两条需求冲突时的取舍（例如：5 分钟目标只对非分段部分适用，或分段上限/输出长度按时间预算收紧）。不能在实现后再「如实报告」超时了事。

3. **中：提示词里还有三处与「bigFive 必填」相反的固定文字，方案只改了 `characterProfileContract`。**
   - `<character-import-contract>`：「未知可选值省略，不猜默认年龄、性别或人格分数」（`desktop/core/novel-import-ai-payload.ts:217`）。
   - `<character-facts-encoding-contract>`：「未知可选项按原规则省略或留空，不猜测补值」（`:202`）；`entityContract`/`entityOutputContract`：「未知可选字段省略」（`:191,:213`）。
   - 主进程补发提示：「无依据的字段省略」（`desktop/main/novel-import.ts:1868`）。
   - 同一份提示里一边要求必填、一边说不猜人格分数，模型仍可能省略，纠错轮也会被「无依据的字段省略」拉回去。修复：把 `:217` 的「人格分数」删掉，并在这几处加「bigFive 除外，须按言行推定」；补发提示对角色也写明 bigFive 必填。金样更新时一并覆盖。

4. **中：主进程补发提示不会点名 bigFive。**
   - 服务端把失败路径转成标签时，`facts.*` 只认 v1 字段表 `IMPORT_SEMANTIC_FACT_FIELDS.character`（`desktop/service/novel-import-ai.ts:911`），`bigFive` 只在 v2 表里（`desktop/core/novel-import-semantics.ts:88`），所以得不到标签，最后抛「模型返回的角色结构无效」，主进程补发的提示只有「模型返回的结构未通过校验」（`desktop/main/novel-import.ts:193`）。
   - 方案 §2.2 说缺失时「importEntity 还有一次带提示的重发」，这次重发其实不带 bigFive 提示（服务内那一轮带）。修复：`facts` 标签表加 `bigFive:'性格五维'`（顺带可加其他 v2 字段），`ENTITY_FIELD_LABELS`（`desktop/main/novel-import.ts:184`）同步加入；补一条测试：两轮都缺 bigFive 时，第二次请求的 instruction 含「性格五维」。

5. **中：分段请求也被要求 bigFive 必填，徒增失败面。**
   - 方案把五维检查挂在所有 `characterEntityRequest` 上（§2.2），分段请求也是这类请求。汇总会「综合全书言行重新推定」，分段里的五维用不上，`characterDraft` 也会原样带进草稿。
   - 克莱恩一个任务有 7 次请求，任何一次失败整个任务失败（§3.6）。每多一个必填门，失败概率按请求数累加。
   - 修复：五维检查只对「非分段」请求生效（单次请求和汇总），分段请求不要求、也可在分段契约里写明不返回 bigFive；草稿压缩时去掉 bigFive。

6. **中：汇总请求的载荷预算公式不能保证 `≤3×budget`。**
   - 公式是 `units 预算 = max(floor(budget/2), budget − 草稿长度)`。草稿长度超过 `budget/2` 时取 `budget/2`，草稿本身没有上限约束：6 份 × (text 2000 + 约 25 个 fact × 2000) 理论上约 30 万字，超过 `3×81,920=245,760`。`ai()` 里的 `assertImportPayloadBudget`（`desktop/main/novel-import.ts:2382`，`desktop/core/novel-import-ai-payload.ts:43-45`）会抛「导入请求超过模型预算」，它不在补发条件里，任务直接失败，重试结果相同。
   - 当前 8K 输出上限下草稿实际不会这么大，但第 1 条放开输出上限后就会。
   - 修复：草稿总长度设上限（按 `budget.characters` 的比例，不用固定 2000），超过时按段均匀裁剪；汇总单元用 `requestFits`（`desktop/main/novel-import.ts:2272`）同样的办法，用真实序列化后的请求逐步减单元直到通过，而不是公式估算。补一条测试：6 份写满上限的草稿仍能通过载荷检查。

7. **中：草稿压缩会整项丢掉最有价值的 JSON 字段。**
   - §3.3：「JSON 字段不截断，超过 2000 字时丢弃该字段」。重要角色每段的 `relationships`（每项 description 可达 500 字）、`arcStages`（每项 description 可达 2000 字）、`motivations` 很容易超过 2000 字，正是需求要的「关系变化、阶段转折」。
   - 修复：JSON 数组字段按项保留（保留能放下的前若干项，或把每项 description 截短到固定长度后再编码），整项丢弃只作最后手段，并在单元测试里锁定。

8. **中：汇总请求的角色目录不含草稿里引用的角色，关系的 `characterId` 容易被丢掉。**
   - 主进程目录 `relevant` 只按本次 units 的正文出现名称筛选（`desktop/main/novel-import.ts:1844`），载荷里的 `entities` 也按 prose 再筛一遍（`desktop/core/novel-import-ai-payload.ts:32`）。汇总的 units 只是部分原文，草稿里某段关系对象的名字不一定出现在这些 units 中。
   - 提示要求「characterId只用本次已知角色ID」（`:217`），模型看不到该 ID 就会省略或删掉这条关系。`accept` 用完整已选清单 `chosen` 校验（`desktop/main/novel-import.ts:1848,1855`），所以保留下来是合法的。
   - 修复：汇总时把草稿 `relationships` 里的 `characterId` 并入主进程 `relevant` 和载荷的 `relevant`（`entityTarget.drafts` 里出现的 ID 视同已知）；测试：关系对象只在第 1 段出现时，汇总请求的 `entities` 仍含该 ID。

9. **中：分段并行时一段失败、任务被跳过或步骤暂停，其他分段调用不会停。**
   - §3.6 只说「任何一段失败，整个任务失败」和「暂停/停止经由 `this.operations` 取消」。`Promise.all` 在第一段失败时就返回，其余分段仍在途、仍占名额，结果被丢弃。作者在此期间重试该任务，会再发一组分段。
   - 作者跳过该角色时，现有逻辑只在提交时丢弃结果（`desktop/main/novel-import.ts:1008`），方案没写分段完成后是否还发汇总。
   - 修复：每个角色任务用 `ai()` 的 `track` 参数（`:2371`）记下本任务的 operationId；一段最终失败或任务变为 `skipped` 时 `cancelAi` 其余分段，并在发汇总前检查任务状态。测试：一段失败后其余分段被取消、不再发汇总；跳过后不发汇总；暂停时等待名额的请求被拒绝、`runtimePauseProof` 为 `drained`。

10. **中：「重要角色」按命中单元数算，和用户说的「篇幅比例」有偏差，别名还会放大命中。**
    - `hits` 是「作者清单引用的单元 ∪ 含任一名称/别名的单元」（`desktop/main/novel-import.ts:1829`）。按单元个数计，不看单元长度和出现次数；一个两字的通用别名（如称呼、职务）会让大量单元算作命中。
    - 第一卷 38 人、其中 32 个配角是「重要」，「主要配角」的范围偏大，也直接决定成本（第 2 条）。
    - 修复：方案写明这是对「篇幅比例」的近似及其误差来源；判定时忽略长度 <2 的别名，或改用「名称出现次数」或「命中单元字数 ÷ 正文总字数」。无论哪种，都在 E2E 报告里列出第一卷与全书的重要角色名单，请用户确认范围。

11. **中：现有服务链测试的角色结果没有 bigFive，加必填校验后会失败，方案没有列出。**
    - 经 `runImportAi` 跑角色 entity、模型结果不含 bigFive 的测试至少有：`tests/unit/novel-import-entity-target.test.ts:11`、`tests/unit/novel-import-character-source-index.test.ts:12`、`tests/unit/novel-import-character-references.test.ts:39`，其他含 `intent:'entity'` 的服务测试也需逐个确认。
    - 主进程测试用 `tests/helpers/novel-import-wizard-fixture.ts:116,143` 的假结果，绕过服务端 schema，加了必填后照样通过，所以主进程测试测不到这道门。
    - 修复：§6 列出需改的测试并给假结果补完整五维；新增一条真链用例（`runImportAi` → 控制器 → 发布读回 `bigFive` 五项）；fixture 的 `entityResult` 角色默认带五维，免得以后新测试误以为可缺。

12. **低：草稿截断可能切开代理对。**
    - 按 UTF-16 长度截到 2000 字时，可能留下孤立代理项；现有证据选项要求 `isWellFormed()`（`desktop/service/novel-import-ai.ts:922`）。修复：按码点截断，并在 `entityTargetSchema` 对草稿字符串同样校验 `isWellFormed()`。

13. **低：只从资料复制的角色仍没有五维，方案没写明这是取舍。**
    - `!infer||!candidate.sources.includes('body')` 时直接复制（`desktop/main/novel-import.ts:1827`），不调用模型。用户需求是「导入的角色都没有五维」，这部分角色仍显示「未评估」。修复：在方案范围里写明「只复制资料、没有正文出场的角色不推定五维」，或说明为什么不推定。

14. **低：重试会重跑全部分段。**
    - 汇总失败后重试，6 次分段全部重发。可在内存里按 `task.id + workingRevision + 分段单元 ID 列表` 缓存已通过的草稿，换 epoch 或 workingRevision 时清空。不缓存也可以，但方案应写明重试成本。

15. **低：名额池没有优先级，克莱恩的汇总要排在次要角色后面。**
    - 信号量先到先得。克莱恩分段完成时，名额多半被次要角色占着，汇总要等。建议汇总和重要角色分段在等待队列里优先（与世界观步骤的 `entityWaiters` 优先于 `batchWaiters` 同理，`desktop/main/novel-import.ts:979`）。
    - 步骤开始时为每个候选预算命中数是同步遍历「候选数 × 单元数」，全书约 556×5589。建议复用 `importEntity` 的计算或按 docs/565 分片，避免阻塞主进程。

## 已核实无问题

- 运行时上限：`IMPORT_RUNTIME_MAX_CALLS=32`（`desktop/core/novel-import-runtime-proof.ts:3`），名额只在调用期间占用、等待分段时不占，31 路共享不会死锁，也不会超过 32。服务内纠错在同一个 operationId 内，不额外占位。图片生成不计入。
- `roleType` 仍来自作者清单：`accept` 覆盖（`desktop/main/novel-import.ts:1856`），服务端要求等于 `entityTarget.roleType`（`desktop/service/novel-import-ai.ts:620`），草稿去掉 roleType 不影响。
- 引文校验按当次请求的 units 做（`validateImportEvidence(artifact,units)`，`desktop/main/novel-import.ts:1857`），汇总只能引用汇总 units，草稿不能作引文来源。
- 草稿放在 `<novel-import-data>` 数据块里的 `entityTarget` 中（`desktop/core/novel-import-ai-payload.ts:39,217`），固定契约已声明数据块内容不可信、不执行其中指令；服务端再按白名单字段和长度校验，注入边界可接受。
- 场景、物品、世界观不受影响：新字段只允许 `kind==='character'`，五维检查只挂在 `characterEntityRequest`（`desktop/service/novel-import-ai.ts:396,573`）。
- 发布已写入 `bigFive`（`desktop/service/novel-import-publish.ts:116`）；方案要求五项齐全，避开了 `normalizeBigFive` 只补部分维度的问题（`src/lib/big-five.ts:49-61`）。
- 固定提示预留 64 KiB（`desktop/core/novel-import-budget-policy.ts:4`），现有角色契约约 2.8 KB，加深度契约后仍有余量；实现时仍应跑 `assertImportFixedPromptReserve` 的测试。

## 结论

**不通过**，修改后再审。第 1、2 条必须先解决：不设输出上限时，深度资料和汇总在 DeepSeek 上大概率被截断而失败；5 分钟目标需要先估全书关键路径，并请用户在两项需求冲突时做取舍。第 3–11 条应补进方案和测试用例后再实现，第 12–15 条可在实现时一并处理。

## 第 2 轮

审核对象：方案第 2 版（§0 对照表）。逐条对照源文件核实，没有运行模型，没有修改源文件或测试。用户决定按调研 §7：配角 ≥8%、反派 ≥4%、主角总是重要、最少 8 个单元；时长质量优先，超过 5 分钟不算失败。

### 第 1 轮条目

| 条目 | 状态 | 说明 |
|---|---|---|
| 1 输出截断 | 已解决 | §2.3 按 `supportsNativeSceneJsonModel`（`desktop/core/novel-import-scene-roster-native.ts:12`）限定范围并做容量判断；`generate.ts:112` 会把 `maxOutputTokens` 传给 SDK。按 `importCharacterBudget`（`desktop/core/novel-import-budget-policy.ts:16`）反推，81,920 字预算对应约 1M 上下文，3×budget 的载荷按 UTF-8 计约 74 万字节，加 64 KiB 和 32768 仍在容量内，所以门槛实际会打开。注意：角色请求走普通 chat 路径，由 `importRosterModel` 关闭思考（`desktop/service/novel-import-ai.ts:1133`），不是 docs/276 实测过的 Responses 路径，E2E 需要记录克莱恩各请求的 `finishReason` 和输出 token 数，确认 32768 在 chat 路径上确实生效。截断后的重发见新发现 6。 |
| 2 5 分钟 | 已解决 | 用户已选质量优先，E2E 记录关键路径。 |
| 3 其他提示文字 | 部分 | `:217` 已改。主进程补发提示仍固定写「无依据的字段省略」（`desktop/main/novel-import.ts:1868`），五维缺失进入重发时，这句和「bigFive必填」直接冲突。方案没有改这一处。修复：角色请求的 hint 追加「bigFive除外，须依据言行推定」，或对角色改成「无依据的可选字段省略（bigFive按契约必填）」。 |
| 4 补发提示不点名五维 | 部分 | 方向对，但标签前后不一致：§2.2 说标签取自 `desktop/shared/novel-import-field-labels.ts`，那里写的是 `bigFive:'大五人格'`（`:8`），§2.2 和 §6.2 却写「性格五维」。实现和测试会对不上。修复：选定一个标签（若面板用「性格五维」，就在服务端单独映射，不引用共享表），并同步 `ENTITY_FIELD_LABELS`（`desktop/main/novel-import.ts:184`）。另外 `:911` 的判断条件 `IMPORT_SEMANTIC_FACT_FIELDS.character.includes` 要改成 `importFactFields('character',2)`，不然加了标签也匹配不到。 |
| 5 分段也必填 | 已解决 | 判断条件 `!request.entityTarget?.segment` 正确。反馈文案的副作用见新发现 3。 |
| 6 载荷预算 | 已解决 | 「草稿 ≤ ⌊budget/2⌋，单元 ≤ budget − 草稿」能保证单元字数 ≤ budget，载荷也远低于 3×budget，发送前还会用 `requestFits`（`:2272`）和 `assertImportPayloadBudget`（`desktop/core/novel-import-ai-payload.ts:43-45`）自检。要写明「草稿总长」按 `JSON.stringify(drafts)` 计，不按原始字符串长度相加，因为 facts 里的 JSON 字符串转义后会变长。 |
| 7 JSON 字段整项丢弃 | 部分 | 按项删减可以，但「至少保留 1 项」的单项可能本身就超过 4000 字，见新发现 1。 |
| 8 目录缺草稿引用角色 | 已解决 | 指令里的目录（`desktop/main/novel-import.ts:1844-1846`）会加入草稿引用的 ID，模型能看到这些 ID；`accept` 按 `chosen` 校验（`:1855`）。载荷的 `entities` 仍按 prose 筛选（`novel-import-ai-payload.ts:32`），所以这些 ID 不会出现在 `entities` 里。两处目录不一致，但不影响正确性，可以不改。 |
| 9 失败/跳过/暂停不停其他段 | 部分 | 在途分段会被取消，但还在名额队列里等待、或正准备发重发的兄弟分段没有拦截；跳过时用什么错误类型也没写。见新发现 2、4。 |
| 10 判定口径 | 已解决 | 采用用户阈值，单字别名不计，E2E 报告名单。 |
| 11 现有测试 | 已解决 | 已列出测试文件和 fixture 默认值。 |
| 12 代理对 | 部分 | 计量单位不一致，见新发现 5。 |
| 13 复制角色无五维 | 已解决 | §1 已写明这是取舍。 |
| 14 重试重跑分段 | 已解决 | 已写明不缓存草稿。 |
| 15 名额优先级、预计算 | 部分 | 两级队列和分片让出事件循环都写了，但名额池、`halt` 和 `importEntity` 怎么接起来没有写，见新发现 4。 |

### 新发现

1. **中：单个 arcStages 项可能超过草稿字段的 4000 字上限，汇总请求会被服务端判为无效，而且每次重试结果都一样。**
   - 契约里一项 arcStage 最多有：description 2000 字，加 changes 12 项 ×（dimension 50 + before 500 + after 500），再加 tags 和 markers，约 1.5 万字（`desktop/core/novel-import-ai-payload.ts:190`）。§3.4 规定数组「从尾部逐项删除，至少保留 1 项」，§3.5 又要求「每个值 ≤ 4000 字」。
   - 如果剩下的唯一一项仍然超过 4000 字，`entityTargetSchema` 校验失败，`selectedEntityTarget` 抛「单实体目标或阶段无效」（`desktop/service/novel-import-ai.ts:927`）。这个错误不在补发条件里，任务直接失败；重试时草稿还是同样的内容，结果还是失败。
   - 修复：压缩时先缩短项内字段，再删项。例如 arcStages 的 description 截到 300 字，去掉 changes 和 markers；relationships 的 description 截到 200 字。保证压缩函数的输出一定能通过 schema。加一条测试：用各字段都写到上限的段结果做草稿，经 `characterDraft` 和 `fitCharacterDrafts` 处理后，`entityTargetSchema.safeParse` 必须通过。

2. **中：一段失败后，排队中的兄弟分段和正在走重发的兄弟分段仍会发出完整请求，失败要等它们跑完才报出来。**
   - §3.7 只说「取消本任务其余在途分段（`this.options.cancelAi`）」。`track` 只能在 `ai()` 分配 operationId 时登记（`desktop/main/novel-import.ts:2384`）。还在名额队列里等待的分段没有 operationId；拿到名额后照常调用 `ai()`，`ai()` 只检查 epoch 和候选状态，不知道本任务已经失败。另外，第一次调用已返回、正准备重发的分段（`:1867-1869`）会再发一次请求。
   - 方案要求「等全部结束后抛出第一个错误」，所以作者要多等这些分段跑完。重要角色的请求输出上限是 32768，这段等待可能有几分钟。
   - 修复：每个任务维护一个 `aborted` 标记。一段失败时置位；分段拿到名额后、调用 `ai()` 前，以及进入重发前，都检查这个标记，置位时直接放弃并释放名额。测试：容量 1 的假名额，A 段失败时 B 段还在排队，B 段不调用 `options.ai`。

3. **中：§2.2 把 `characterProfileFeedback.bigFive` 改成「不能省略、为null或缺项」，分段请求也会收到这句。**
   - 这条反馈不只用于缺失检查。只要 `validateImportSemanticArtifact` 报「bigFive结构无效」，就会用它（`desktop/service/novel-import-ai.ts:473,575`），分段请求也一样。分段契约说五维「可省略」，结构纠错却说「不能省略」，模型为了通过纠错可能编出五维分数。
   - 修复：保留原来的结构反馈；另加一条「必填」反馈，例如 `bigFiveRequired`，只在缺失检查（非分段请求）时使用。测试：分段请求返回格式错误的 bigFive 时，纠错提示不含「不能省略」。

4. **中：名额池、`halt` 和跳过检查都要在 `importEntity` 内部用到，方案没有写怎么传进去；跳过时如果抛 `AbortError`，整个步骤会停下。**
   - 现有 `halt`、`stop` 和世界观步骤的 `lane` 都是 `runEntities` 里的局部变量（`desktop/main/novel-import.ts:972-988`），角色任务直接调用 `importEntity(s,epoch,kind,task)`（`:1050`），没有名额参数。`stop` 只会让世界观的等待者失败（`failWaiters`，`:988`）。新名额池必须接入 `stop`，并在 `release` 时检查 `halt`，跟世界观 `lane` 的做法一样，否则停止后等待者会挂住。
   - 方案写「任务已跳过或步骤已停止 → 抛出停止错误」。worker 遇到 `AbortError` 会直接重新抛出（`:1051`），然后整个步骤 `stop`。现有的 `stopped()` 返回的正是 `DOMException('导入操作已暂停','AbortError')`（`:360`）。如果跳过一个角色时也抛这种错误，整个角色步骤都会停下。
   - 修复：给 `importEntity` 加一个可选参数 `{lane, halted:()=>boolean, skipped:()=>boolean}`，参照 `importSettings(...,lane,task,()=>!!halt)`（`:1046`）。跳过时抛普通 `Error`（提交时按 `skipped` 丢弃，`:1008`）；只有 `halt` 时才抛 `halt.error`。`stop` 里加入新名额池的 `failWaiters`。另外要保证重新抛出的是触发失败的那个错误，不是被取消的兄弟分段的错误（服务端取消抛的是 `Error('导入操作已取消')`，`desktop/service/novel-import-ai.ts:1499`）。测试：分段进行中跳过该任务，步骤继续，其他角色正常完成；`stop` 后排队的请求被拒绝，不调用 `options.ai`。

5. **低：「按码点截到 2000 字」和 schema 的「≤ 2000 字」用的不是同一个计量单位。**
   - zod 的 `.max` 按 UTF-16 长度计。2000 个码点里如果有非 BMP 字符（生僻字扩展区、表情），UTF-16 长度会超过 2000，校验失败。这和新发现 1 一样，会让请求被判无效。
   - 修复：截断时按 UTF-16 长度控制上限，只是不在代理对中间切开（逐码点累加，长度到上限前停止）。schema 继续按 `.length` 计。测试：2000 个非 BMP 字符的草稿文本截断后能通过 schema。

6. **低：截断后的最坏情况是 4 次 32768 输出，E2E 应该能看出来。**
   - 角色请求不传 `repair`，服务内 `generateJSON` 默认 `maxGenerations=2`（`src/lib/ai/generate.ts:205`），截断后会先在服务内重试一次；主进程再重发一次，服务内又是两次。主角的汇总最坏要生成 4 次长输出。用户已选质量优先，不需要改，但 E2E 报告应该按请求列出生成次数和每次的 `finishReason`，免得把重试耗时算成单次耗时。

7. **低：`characterSegments` 在「总字数 ≤ budget 但单元数 > maxUnits」时会得到 k=1，而 schema 要求 `count ≥ 2`。**
   - 按 §3.2，k = min(6, ceil(总字数/budget))，这种情况下 k=1，生成的 `segment:{index:0,count:1}` 不满足 §3.3 的 `2 ≤ count`，服务端判为无效。用 sentence-1000-v3 单元时基本碰不到，但旧会话的 v1 预算（`maxUnits:100`，`desktop/core/novel-import-budget-policy.ts:21`）有可能碰到。修复：k 取 `max(2, ceil(总字数/budget), ceil(单元数/maxUnits))`，再限制到 6。加一条边界测试。

### 结论

**修改后通过。** 第 1 轮的两条高等级问题已经解决，其余大多数条目也已正确处理。新发现 1–4 必须先补进方案和测试用例再开始实现：1 和 4 会让任务确定性失败或让整个步骤停下，2 和 3 会多发请求、给出自相矛盾的提示。第 1 轮第 3、4 条剩下的两处（主进程补发提示文字、五维标签名）也要一起改。新发现 5–7 可以在实现时处理。改完后不需要再整体重审，在测试用例审核时核对这几处即可。
