# 615 角色大五人格与重要角色深度分析 测试用例 · 独立审核

审核对象：`docs/615-character-import-depth-cases.md`（第 1 版）。对照 `docs/615-character-import-depth-plan.md`（第 2.1 版，含 §0、§0b）与 `docs/615-character-import-depth-plan-review.md`（第 1、2 轮）。核对了 `tests/helpers/novel-import-wizard-fixture.ts`、`desktop/service/novel-import-ai.ts`、`desktop/main/novel-import.ts`、`desktop/core/novel-import-budget-policy.ts`、`desktop/shared/novel-import-field-labels.ts`、`src/components/content/CharacterPanel.tsx`。没有运行测试，没有修改源文件或测试。

附带观察：工作区里已有未提交的 `desktop/core/novel-import-character-depth.ts` 和 `tests/unit/novel-import-character-depth.test.ts`。本审核只看用例文档与方案，不以这两份文件为依据。按 AGENTS.md 的顺序，用例改完并复核后，再以它们为准做 RED/GREEN。

## 结论

**修改后通过。** U/S/M 三层基本覆盖了方案要求和两轮审核的修复项，期望值大多直接取自方案常量和文字，E2E 也没有把合成结果当作真实目标证据。但有三处用例在现有方案下不能成立或测不出缺陷（高 1–3），另有若干修复项缺少能失败的断言（中）。改完高、中两级后，不需要整体重审，复核这些条目即可。

## 方案 §0b 回填核对

| 条目 | 方案正文 | 说明 |
|---|---|---|
| R1-3 重发提示 | §3.7 已写 | 一致。 |
| R1-4 标签 | §2.2 第 4 点已写 | 一致。共享表 `novel-import-field-labels.ts:8` 是「大五人格」，面板 `CharacterPanel.tsx:789` 是「性格五维」，方案选择单独映射为「性格五维」，前后一致。 |
| 新 1 单项过长 | §3.4 已写 | **不自洽**，见高 2。只把项内文字截到 200，一个 arcStage 含 12 个 changes 时仍约 12×(50+200+200)=5400 字，超过 4000；按正文「再逐项删除；仍超过时删除该字段」，结果是整个 arcStages 字段被删掉。这满足「通过 schema」，但和审核要的「保住阶段信息」相反，用例 CD-U15b 也写成了「至少保留该项」。 |
| 新 2 aborted | §3.7 已写 | 一致。 |
| 新 3 bigFiveRequired | §2.2 第 1、3 点已写 | 一致。 |
| 新 4 名额池接线 | §3.7 末条、§3.8 已写 | §3.7 伪代码仍写「任务已跳过或步骤已停止 → 抛出停止错误」，和同节末条「跳过抛普通 `Error('清单项目已跳过')`」矛盾。建议把伪代码改成「已停止 → 停止错误；已跳过 → `Error('清单项目已跳过')`」。 |
| 新 5 码点与 UTF-16 | §3.4 已写 | 一致。 |
| 新 6 finishReason | §6.7 已写 | 一致，但用例 E 层没有落实，见中 6。 |
| 新 7 单段 | §3.2 已写 | 一致。 |

另外，§3.2 的「按字数把 hits 顺序切成 k 个连续组」没有给出切分规则（每组目标字数、余数放在哪一组、单元跨边界怎么算），无法从方案推出具体的分组边界，见高 1。

## 发现

### 高

1. **CD-U08 的期望自相矛盾，CD-U08/U09/M02 的分组边界无法从方案推出。**
   - CD-U08：10 个单元各 100 字，budget 250，k=4。10 个单元分 4 组，必有一组 3 个单元（300 字 > 250）。按 §3.2，这一组会被裁到预算内，丢掉单元，所以「并集按顺序覆盖」和「每组 ≤ 250」不能同时成立。
   - §3.2 没写切分规则，用例只能写「连续、不重叠」，测不出切分算法错误（例如前几组塞满、最后一组几乎为空）。
   - 修复：先在方案 §3.2 写死切分规则，例如「每组目标字数 = ⌈总字数/k⌉，按顺序累加，加入下一个单元会超过目标时开新组，最后一组收余数」。然后 CD-U08 改为能整除的数据（例如 8 个单元各 100 字，budget 250 → k=4，每组恰好 2 个，并集覆盖全部），再单列一条「组超预算被裁剪」的用例，写出具体保留的单元 ID。CD-U09 给每个单元设不同的名称出现次数，写出每组应保留的单元 ID 列表。

2. **CD-U15b 的期望与方案相反；CD-U15 的「前面的项原样保留」也与方案冲突。**
   - CD-U15b：1 个 arcStage，12 个 changes（各 500+500 字），description 2000 字。按 §3.4，项内文字截到 200 后仍约 5400 字，然后删掉这一项，再删掉字段。用例却期望「至少保留该项」。实现者只能二选一：照方案做，用例失败；照用例做，偏离方案。
   - CD-U15：§3.4 规定先把每项 description 截到 200 再删项，所以 description 超过 200 的项不会「原样保留」。
   - 修复：先改方案。建议：项内文字截到 200 后仍超限时，先从尾部删 changes/markers 子项，最后才删项，并保证 arcStages、relationships 至少保留 1 项。然后 CD-U15b 写具体期望（保留 1 项、description 长度 200、changes 剩余个数、总长 ≤ 4000、通过草稿校验）。CD-U15 的数据改为每项 description ≤ 200 字，这样「前面的项原样保留」才成立；另加一条 description 超 200 的用例，断言被截到 200。

3. **CD-M05/M06/M07/M08b 的数据规模达不到名额上限，有没有名额池、优先级都会通过。**
   - M 层夹具只有 5 个角色。主角最多 6 段，其余各 1 次，同时在途最多约 10 个，远低于 31。所以「峰值 ≤ 31」「重要角色先开始」「汇总优先于排队的次要角色」「等名额的段不发送」在没有名额池、没有排序时都成立。
   - `WIZARD_CHARACTER_CONCURRENCY` 是常量 31（`desktop/main/novel-import.ts:56`），方案没有给出可注入的容量。
   - 修复：另建一组夹具，至少 40 个次要角色，在任务顺序上排在重要角色之前；假模型用挂起门挡住返回。断言：峰值**恰好** 31 且全程 ≤ 31；第一批 31 个请求里包含主角的分段；先放行一个次要请求时，排队的主角汇总先拿到名额；M08b 在名额占满、兄弟段确实处于等待时触发失败，断言该段的 `options.ai` 调用次数为 0。不能把「Promise 已创建」当作已发出请求。

### 中

1. **CD-M08 没有断言最终错误是原始失败。** 第 2 轮新发现 4 要求重新抛出触发失败的错误，不能是兄弟段被取消后的 `Error('导入操作已取消')`。修复：断言任务记录的错误文字等于第 2 段的结构错误，并且不是取消错误。

2. **M 层的「缺五维」靠假模型无法自然产生。** fixture 的假模型绕过服务端 schema（第 1 轮第 11 条已指出），主进程不会自己检查五维。CD-M11b「汇总两次都缺 bigFive」必须写明假模型抛出的错误文字，而且要用服务端在 R1-4 修复后会产生的那条（含「性格五维」）。更好的做法是让这条用例经真实 `runImportAi`，只把 `generateText` 换成受控输出，断言第二次 controller 请求的 instruction 含「bigFive不属于可省略字段」和「请核对性格五维的字段结构」。同时加反例：分段请求和场景请求的重发提示不含这句。

3. **M 层预算的设定方法没写。** fixture 默认 `contextWindow:1048576`（`novel-import-wizard-fixture.ts:23`），v2 预算是 `min(120000, ⌊(ctx−65536)/12⌋)`，下限 ctx 是 262144（预算 16384 字）。「预算能容纳约 30 个单元」需要通过 `fixture(..., {models:{text:{...model,contextWindow:N}}})` 实现，单元长度也要相应设定。修复：写出具体的 contextWindow、单元字数、maxUnits，以及由此算出的 budget 和每个角色的 k。CD-M02 的 k 公式还要补上 `max(2, …, ⌈个数/maxUnits⌉)`，与 §3.2 一致。

4. **几处提示词互斥没有反向断言。** 第 1 轮第 3 条和第 2 轮 R1-3 的核心是同一份提示里不能既「必填」又「可省略」。CD-S08 只断言分段含「可省略」。修复：分段提示**不含**「bigFive必填」；单次 depth 提示含「bigFive必填，综合本次全部言行推定」；CD-S07 断言 `:217` 的新句「bigFive按角色原生字段契约依据言行推定」和「不造身高体重或成长阶段」原文；CD-S02b 断言结构反馈里不再有「不造默认分数」、含「依据原文言行推定」。

5. **场景、物品、世界观与现有角色测试的回归没有列出，全量 `npm test` 也没写。** 方案 §1 明确不改这些步骤，§6.6 要求全量对比基线。用例只有 CD-S09 的提示词哈希。修复：增加「回归」一节，列出定向运行的文件，至少包括 `novel-import-character-performance`、`novel-import-character-runtime-capacity`、`novel-import-character-evidence-options`、`novel-import-character-profile-ai`、`novel-import-character-prompt`、`novel-import-character-commit`、`novel-import-character-scope-cache`、`novel-import-scene-entity`、`novel-import-scene-profile-guidance`（32768 上限仍只对场景原有范围生效）、`novel-import-item-profile`、`novel-import-item-performance` 和世界观步骤的并发/暂停测试；再写「Node 24 全量 `npm test`，失败项与改动前基线逐项对比」。用 xargs 传文件列表，并确认执行的测试数 > 0。

6. **E 层缺少 §6.7 和 §0b 新 6 的逐请求记录。** CD-E05 只记起止时间，没有 `finishReason`、输出 token 数和第几次尝试；§5 风险表的「各段草稿与最终资料的 arcStages/relationships 数对比」也没有用例。修复：E 层开启 `observeImportUsage` 的调试输出（`desktop/service/novel-import-ai.ts:690-695` 已输出 `generation`、`outputTokens`、`finishReason`），按 operationId 汇总每个角色请求的尝试次数和结束原因，单列 `finishReason==='length'` 的次数；另记克莱恩各段与汇总结果的 arcStages、relationships 个数。记录来源要写明，不能只靠 `runtime.json` 的最近采样，就说没有遗漏。

7. **CD-E02 的通过条件是循环的。** 「主角、配角 ≥8%、反派 ≥4% 都在内」如果直接取实现输出的名单，实现算错也会通过。修复：用保存的会话（正文单元、清单 roleType、名称/别名、作者引用单元）按方案公式独立重算命中数和名单，与实际带 `depth:'major'` 的请求集合逐一比对；同时与方案 §3.1 的估算（28 人、15 人分段、36 次分段 + 15 次汇总）对照，如实报告差异。

8. **CD-E03 的基线来源和对象不具体。** 要写明基线 `c83ecd63` 的读取位置和读取方式、5 名反派的具体名单（由 E02 重算得到），以及「不低于」不达标时怎么记录（记为质量未达标，不改阈值）。

### 低

1. CD-U12 的「'50'（字符串）」含义不清，应写成 `{"openness":"50",...}`（值是字符串）。再补两条：五项都合法但多包一层数组、五项中有 `null`。
2. CD-U02/U03 只用了能整除的 total。补一条不能整除的，例如 total 1001：配角阈值 ⌈80.08⌉=81，hits 80 为 false、81 为 true，防止实现用浮点乘法或向下取整。
3. CD-U14 补「截断不过度」：结果 `.length` ≥ 1999，且截断点正好落在代理对前时，不留下半个代理项。CD-U06 补一个单个非 BMP 字符的别名（`.length` 为 2），写明按方案「长度 < 2」计。
4. CD-U15c 用固定种子的伪随机数，失败时输出种子和样本。`entityTargetSchema` 目前没有导出（`desktop/service/novel-import-ai.ts:922`），要写明是导出供测试，还是经 `runImportAi` 的前置校验来测。
5. CD-U17 补优先级用例：cited + source 超过预算时，cited 全部保留、source 部分保留。CD-U16 补「按比例缩短」：不能只删掉后面的草稿。
6. CD-S05 补：`depth` 取 `'major'` 以外的值；只有 drafts、没有 depth；drafts 的 segment ≥ 6；fact 值 4001 字；`segment.index` 为负数或非整数。CD-S01 补 depth 单次请求（无 segment）缺五维时失败。
7. CD-S02 的主进程部分：`entitySchemaFeedback` 没有导出（`desktop/main/novel-import.ts:185`），要写明经 controller 观察第二次请求的 instruction。除 bigFive 外，加一个 v2 字段（例如 arcStages→「成长阶段」）的标签匹配，验证 `:911` 确实改成了 `importFactFields('character',2)`。
8. CD-M11 补「模型未返回可解析的 JSON」这一种；CD-M01 写明配角 A 走单次请求，带 `depth:'major'`，不带 segment 和 drafts；补一条命中比例的分母只算正文单元、不算资料单元。
9. CD-M14 要写出怎样构造「第一次自检不过」：`fitCharacterDrafts` 已把草稿压到 ⌊budget/2⌋，需要用大目录或贴近上限的单元才能让序列化后超限。
10. E 层写明运行前检查隔离根的模型 Key（`/private/tmp` 清理后需要重新添加模型）、使用的构建 commit，以及每项结论对应的证据文件路径；`docs/requirements-traceability.json` 增加本需求条目，未执行的 E 项不标为通过。

## 已核实无问题

- 期望值大多直接写方案常量与文字：8%/4%/最少 8 个、32768、2000/4000、6 段、31 路、「清单项目已跳过」、各段契约原文。
- 服务链层的手段可行：`importAiResponseSchema`、`generateImportAiJson`、`runImportAi` 都已导出；`generateText` 可注入并能断言 `maxOutputTokens`，`novel-import-scene-identity-service.test.ts:85` 用的就是这个办法。
- 主进程层可行：fixture 有 `setAi`、`entityResult`、`over.models`，能驱动角色步骤并改小上下文窗口。
- CD-M08b、M09b、M10b 分别对应第 2 轮新发现 2、4，以及 `stop` 拒绝等待者；CD-S02b 对应新发现 3；CD-U10 对应新发现 7；CD-U14 对应新发现 5；CD-I01 补上了 fixture 绕过服务端 schema 留下的空缺。
- E 层使用真实 Electron 加真实模型和隔离根，只选「小丑」卷；合成数据只用占位名；时长按用户决定只记录、不设通过线。没有把合成或假模型结果写成真实目标通过。
