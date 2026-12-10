# 624 · AI 世界线事件时间先后 方案修订 1 与测试用例独立审核

审核对象：`624-ai-worldline-chronology-plan.md`（修订 1，下称“方案”）、`624-ai-worldline-chronology-test-cases.md`（下称“用例”），并对照上一轮审核 `624-ai-worldline-chronology-plan-review.md`（P1–P13）、草稿 `src/lib/planning/time-offset.ts`、草稿 `tests/unit/planning-ai-chronology.test.ts` 与当前代码。只读审核，未改源码。

## 一、P1–P13 落实情况

| 项 | 结论 | 说明 |
|---|---|---|
| P1 同批 fork | 已解决，有遗漏 | §1 规定遇到 `fork` 前先换算。未说明待换算事件的锚点在 fork 之后才 put 时怎么办，见 Q6 |
| P2 缺 kind | 已解决 | 带 offset 默认 exact；unknown/window 报错；window 不支持 offset 已写明。AC-10a 覆盖 |
| P3 后续 put | 已解决 | 只有带 `time` 的后续 put 替换，delete 丢弃。AC-09、AC-10b 覆盖 |
| P4 父事件死锁 | 部分解决 | 场景 1 改报“给 P 定位并用 duration 覆盖”。实现方式靠匹配报错文字，与草稿测试的接口不一致，见 Q1。场景 2（years 日历或 `hoursPerDay=null`、父 `duration=0` 只有一个点）只在改法里提了一句，没有用例，见 Q10 |
| P5 检查点 | 部分解决 | 只保留规则 b 阻塞、单个待定位不阻塞、风险段按 `workflowView` 实际行为改写，这几处正确。新问题：冻结前史被排除得过多（Q2）；作者故意设的同刻事件与工作流提示词冲突，流程会卡死（Q3）；风险段仍写“至少 1 小时”（Q3） |
| P6 coverageNote | 已解决，措辞有问题 | 新文字会让评审模型因单个待定位事件扣分，见 Q7 |
| P7 换算回退 | 方案已解决，代码未跟上 | 回退条件、运算顺序、整数/小数混合、null 单位报错、只换算一次都已写明。`time-offset.ts` 仍用 24/30/12 补 null，见 Q12 |
| P8 (line, id) 与总数 | 已解决 | 以 `line + id` 为键，“共 N 处”已写入。AC-18a 的场景没有真正测到，见 Q9 |
| P9 label 与回执 | 已解决 | 规则 c 只在有 anchor 时检查；回执加 `timeline`；残余风险已写入。`treeTime` 参数未定，见 Q8 |
| P10 最小间隔 | 已解决，有浮点问题 | years 日历 1 天、其他 1 小时。比较没有容差，years 日历恰好差 1 天会被误报，见 Q4 |
| P11 window | 部分解决 | 写明按下界参与比较。没有回答“AI 新建事件是否允许 window”，也没有用例，见 Q11 |
| P12 schema | 已解决 | conventions 给完整 JSON 示例 |
| P13 面板采用 | 已解决 | 400 `PLANNING_CHRONOLOGY` 写入方案，AC-26a 覆盖。`desktop/handlers/novels/[id]/planning/route.ts:22-26` 已把 `PlanningError` 映射为 400 |

## 二、发现

### Q1 必须修改：`assertChronology` 的签名和父事件报错改写的位置，方案与草稿测试不一致

方案 §2 写的是 `assertChronology(before, after)`，§2 末尾又写“`validatePlanning` 抛出‘父事件范围尚未明确’时，`proposePlanning` 和采用流程改报 `PLANNING_CHRONOLOGY`”。草稿测试把这两件事合在一起，用的是 `assertChronology(before, () => apply(before, ops))`（`tests/unit/planning-ai-chronology.test.ts:105,132,142`），由 `assertChronology` 执行回调、捕获父事件错误再改写。测试还用到方案没有提到的导出 `timeCollisions`（`:3,101,148`）。

另外，`applyPlanningOperations` 在末尾调用 `validatePlanning`（`domain.ts:875`），父事件错误由 `check()` 抛出，code 是默认的 `PLANNING_INVALID`（`domain.ts:287-293`，`:549-553`）。按文字 “父事件范围尚未明确” 识别这个错误很脆弱，文案一改就失效。

改法：方案写明 `assertChronology(before, build: () => PlanningData)` 和 `timeCollisions(data)` 的签名与职责。`domain.ts:552` 的检查改用专用 code（如 `PLANNING_PARENT_UNPOSITIONED`），`assertChronology` 按 code 捕获并改写，手工路径仍显示原文字。

### Q2 必须修改：冻结前史“不作为碰撞对象”排除过多，分叉线上的新事件可以和分叉点同刻而不被发现

P5 只要求排除“冻结事件之间”的重合。方案 §2 改成冻结前史“不参与检查，也不作为碰撞对象”，§4 同样只比较非冻结事件。

失败场景：分叉点事件 `duration` 默认 0（`domain.ts:46`），冻结副本的起点等于边界（`domain.ts:820-847`）。AI 在分叉线上新增事件 `{anchor: 分叉点, boundary: "end", offset: {}}` 或 `value: 0`，起点也等于边界。两者同刻，同在分叉线上，没有祖先关系，但冻结副本被排除，规则 b 不报。这违反 C1。“分叉之后立刻发生”是常见写法。

改法：冻结事件自身不作为“改动的事件”被检查，冻结事件之间的重合不报；但改动的非冻结事件与同线冻结事件之间仍按规则 b 比较。`plotBlockers` 同理，只排除“两件都是冻结事件”的对。补用例：分叉线新增事件与冻结分叉点同刻，应报“时间相同”；两个冻结副本之间同刻，不报。

### Q3 必须修改：作者手工设成同刻的事件会让创作流程卡死，风险段的“1 小时”与最小间隔不一致

`workflowView`（`story-workflow.ts:152-170`）中，世界线有阻塞项时世界线子键为 `review`；`plotBlockers` 只在世界线无阻塞时才评估叙事线（`:57`），整个 plot 环节停在 `review`。方案风险段接受了“作者故意设成同一时刻的事件也会被阻塞”，但 `src/lib/prompts/story-workflow.ts:7` 要求 AI “不为通过检查覆盖作者已认可的规划”。AI 按提示词不能改，阻塞项又要求改，流程没有出口。

另外，风险段写“需要错开至少 1 小时”，years 日历的最小间隔是 1 天（§2），应写“最小间隔”。

改法（选一个并写进方案和用例）：
- 阻塞项文字和提示词写明：重合事件涉及作者已认可的规划时，先用 askUserQuestion 请作者确认错开方式，作者同意后再提案；或
- 只对 AI 最近提案改动过的事件阻塞（需要来源记录，改动较大）。

同时建议真实目标系统验证加一项：打开一个已导入的作品（如 LOTM 第 1 卷导入结果）的创作流程，记录 `plotBlockers` 报出的同刻对数。导入第 17 步的时间整理可能给同章事件写相同时刻，影响面需要实测，不能只写“影响限于真正挤在一起的数据”。

### Q4 必须修改：最小间隔比较没有容差，years 日历“相差 1 天不报”会失败

用 Node 实测 `(b + 1/365.2425) - b`：b 取 10、-5、7.3 时结果比 `1/365.2425` 小约 `1.1e-16`，b 取 0.1 时小约 `3e-18`。AC-13 正好用锚点 10 加 `{days: 1}`（测试 `:94-95`），按“相差不到最小间隔”严格比较会误报。gregorian 平均值换算也会出现小数小时。

改法：方案写明比较时带容差，例如 `diff < gap - 1e-9 × max(1, |a|, |b|)` 才算重合。补一个锚点值较大（如 1349 年的小时值）的边界用例。

### Q5 必须修改：用例文档 AC-10e 的期望值写错

AC-10e 写“用平均值（730.5 小时）”。`ERA_YEAR_HOURS / 12 = 24 × 365.2425 / 12 = 730.485`（Node 实测）。草稿测试 `:76` 用的是正确公式。文档改为 730.485。

### Q6 建议：fork 前换算时，待换算事件的锚点还没创建怎么办

方案规定“遇到 fork 前换算全部待换算事件”，又允许“锚点在同一批后面才创建”。如果一个待换算事件的锚点在 fork 之后才 put，fork 前无法换算。此时这个事件以 `value=0` 和不存在的锚点留在数据里，fork 的跨界检查对它调用 `resolveTime`（`domain.ts:824-834`），会抛出“时间参考已不存在”，模型看不出原因。

改法：fork 前换算时，锚点不存在的待换算事件直接报错“‹事件›的锚点须在 fork 之前创建”；或者只在该事件属于 fork 来源线时报错，其他线推迟到批次末尾。补一条用例。

### Q7 建议：新 coverageNote 会让评审模型因单个待定位事件判不通过

新文字“AI 创作的事件须有明确且互不相同的时间；待定位或时间相同的事件请在 issues 中指出”没有说待定位是否扣分。评审模型很可能把它当作缺陷，检查点变成 `improve`。这与 §4“单个待定位不阻塞，导入作品和作者保留的待定位仍可通过”不一致。建议写明：时间相同必须指出；待定位事件列出即可，只有关键事件待定位时才影响是否通过。AC-21b 补一条对新文字的断言。

### Q8 建议：回执 `timeline` 的 `treeTime` 参数和幂等分支要写明

- `treeTime(value, precision, yearShown)`（`worldline-layout.ts:346-357`）在 precision 为 month/year 时输出“约5年1月1日”。两件相差几小时的事件会显示成同一文字，回执要展示的先后看不出来。建议回执固定用 `hour` 精度、`yearShown=false`，或同时给出解析后的小时数。
- 方案说“重复提交同一提案走幂等分支，不变”。幂等分支（`planning.ts:571-579` 不进入计算）返回的回执没有 `timeline`，同一提案两次回执内容不同。建议幂等分支也重新计算 `timeline`（只读，不影响幂等），或写明不带。
- 世界线有 `timeBases` 时，面板可以按时间基准显示（`adapterFor`，`worldline-layout.ts:438-451`），回执固定用世界线自身日历。这一点可以接受，写进方案即可。

### Q9 建议：AC-18a 的场景没有被测到

用例 AC-18a 是“改根锚点时间，22 个链式依赖事件因此全部重合”，即旧数据已有链式依赖，本次只改根锚点。草稿测试把它和 AC-19 合成一个测试（`:130-138`），用的是全部新增事件的 `lotmLike()`，没有覆盖“只改根锚点、依赖事件因锚点移动算改动”的路径。建议单独写：旧数据 22 个事件都锚定在根事件且 `value` 各不相同，本次 put 根事件的 time，使依赖事件互相重合，断言报错含“共 N 处”且最多列 10 条。

### Q10 建议：P4 场景 2 没有用例

years 日历（或 fixed 且 `hoursPerDay=null`）下父事件 `duration=0`，父范围只有一点（`domain.ts:541-548`），两个兄弟子事件必然同刻或越界。方案的改法提示要求“父事件用 duration 覆盖它们”。补一条用例：两个子事件错开后提案被拒，报错含 duration 提示；父事件补上 duration 后通过。

### Q11 建议：window 事件需要明确能否由 AI 新建，并补用例

方案只写“window 事件按下界参与比较”。window 表示起点不确定，与 C1 的“明确先后”有张力。请写明 AI 新建事件是否允许 window。无论是否允许，都补用例：window 事件与另一事件下界相同，报“时间相同”；锚定到 window 的事件（`resolveTime` 在 `domain.ts:332-333` 返回空）报“没有可定位的时间”。

### Q12 必须修改：`time-offset.ts` 与方案 §1 的不一致

- **null 单位不报错。** `offsetHours` 的 fixed 分支用 `cal.hoursPerDay ?? 24`、`daysPerMonth ?? 30`、`monthsPerYear ?? 12`（`time-offset.ts:34-36`），方案要求报错“该世界线日历没有‹月›”。单位之间有依赖：年需要月和日，月需要日（日历适配器同样按 `fixedYear ← fixedMonth ← fixedDay` 链式判断，`worldline-layout.ts:178-180`）。所以 `daysPerMonth=null` 时 `months` 和 `years` 都要报错，`hoursPerDay=null` 时 `days`、`months`、`years` 都要报错，只有 `hours` 可用。AC-10d 只测了 `daysPerMonth=null` 加 months，应补 years 和 `hoursPerDay=null` 两种。
- **`base=null` 时仍返回数值。** 注释说 `base` 为 null 表示锚点未定位，但 fixed、years 分支忽略 `base`，gregorian 分支回退到平均值，都会返回一个数。调用方如果把它当作有效结果，会写出一个看似已定位的 `value`。建议 `base=null` 时直接抛错或返回 null，由调用方保持事件待定位并交给规则 a 报错。
- **跨纪元的公历运算。** 有纪元时，日期运算在参考点所在纪元的框架内完成（`civilShift` 返回 `-at.start`，`:57-61`）。结果落进下一个纪元后，面板按新纪元起点显示（`worldline-layout.ts:200-204`）。新纪元起点不一定对齐旧纪元的年初，月末截断和“同一天”在显示上可能对不上。数值上是连续的，影响不大，建议在方案里记一句，或在跨纪元时改用平均值。
- **已确认一致。** gregorian 无纪元时 `civilDays(1970,1,1)×24 + epochMs/MS_HOUR` 与适配器的 `EPOCH_1970_HOURS + epochMs/MS_HOUR` 一致；纪元判断 `era.start <= base` 与 `eraAt` 一致；日号取整与 `dayIndex` 一致；“年月都是整数才走日期运算，否则全部用平均值”与 §1 一致；years 日历公式与 §1 一致；`timeOffsetSchema.strict()` 会拒绝 `weeks` 等未知键。

### Q13 建议：用例还缺的场景

- **规则 c 的匹配表。** 只测了“五年前冬”“覆灭当夜”。建议用表格测正反例：“坠入古冢后两个时辰”“外门考核后十日”“次年三月”“半年后”“三日前”应命中；“后山解围”“前朝旧事”“大战前夕”“第二重”不应命中。再补 `boundary:end`、起点等于锚点终点的情况。
- **改动判定。** 只改 `duration`、只改 `line` 的 put 算改动；只改 `time.label` 的 put 因为 `time` 整体替换（`domain.ts:736-737`）会变成 unknown，应被规则 a 拒绝。这一条也应写进 conventions，提醒模型改时间要写完整 `time`。
- **offset 输入错误。** `{weeks: 1}`、`{year: 1}` 这类拼错的键要报出可读的错误。
- **gregorian 其他分支。** 无纪元且 epoch 可解析时走日期运算；默认 epoch “故事开始” 不可解析时用平均值。
- **AC-20 太简单。** 草稿测试把每个事件锚定到前一个、统一 `{days: 1}`（`:141`），只验证了单调链。建议加入负 offset（前史，如 `{years: -5}`）、`boundary: "end"`、多个事件共用一个锚点的情况，再断言排序。
- **检查点用例尚未落地。** AC-21、AC-21a、AC-21b、AC-22、AC-23 是 `plotBlockers` 和评审材料的用例，草稿单元测试只测了 `timeCollisions`，而且 AC-21a/22 的测试数据（`:147`）没有分叉，测不到“冻结前史之间重合不阻塞”。需要真正构造带 `fork` 的数据并调用 `plotBlockers`。
- **采用时重新换算。** 提案快照保存原始输入（`operationSchema` 的 `value` 是 `z.record(z.string(), z.unknown())`，`domain.ts:253`，offset 会被保留），`applyPlanningProposal` 用快照重新跑一遍 `applyPlanningOperations`（`planning.ts:619-627`）。AC-25 应断言采用后的起点与提案回执 `timeline` 一致，并补“重复采用同一提案返回原版本”。

## 三、结论

**方案：需修改后通过。** 修订 1 落实了 P1–P3、P6–P13 的主体，P4、P5 部分落实。还需要修改的有 Q1（接口与报错识别方式）、Q2（冻结事件排除过多）、Q3（作者同刻数据导致流程卡死、风险段单位）、Q4（比较容差）。Q6–Q8、Q11 建议一并写明。

**测试用例：需修改后通过。** 用例总体与方案一致，覆盖了 P1–P3、P13 的主要路径。必须修改的是 Q5（AC-10e 期望值），以及按 Q1–Q4、Q12 调整或新增用例：assertChronology 的回调接口、分叉线新事件与冻结事件同刻、作者同刻数据的流程出口、浮点边界、null 单位的完整组合。Q9、Q10、Q13 列出的缺失场景建议补齐，其中检查点用例（AC-21 系列）必须真正调用 `plotBlockers` 并使用带分叉的数据。

**`time-offset.ts`：需按 Q12 修改。** fixed 日历 null 单位要报错（含单位依赖），`base=null` 不应返回数值。其他换算规则与方案 §1 一致。
