# 624 · AI 世界线事件时间先后 技术方案独立审核

审核对象：`docs/624-ai-worldline-chronology-plan.md`（下称“方案”），对照调研 `624-ai-worldline-chronology-research.md` 与当前工作区代码。只读审核，未改源码。

## 总体判断

根因判断成立：AI 写事件只有 `proposeNovelPlanning → proposePlanning → applyPlanningProposal → mutatePlanning → applyPlanningOperations` 一条路（`src/lib/ai/planning-tools.ts:61-84`、`src/lib/services/planning.ts:545,619-627`），`validatePlanning`（`src/lib/planning/domain.ts:475`）不拒绝同一时刻和 unknown，`plotBlockers`（`src/lib/services/story-workflow.ts:54`）只在“全部未定位”时阻塞。方案采用“offset 输入 + 提案/采用时校验 + 检查点暴露”能堵住截图中的情况（value 全 0、链式锚定、unknown）。

下列问题会让合法提案被误拒、提案与预期不符，或让检查点永久卡住。修改后可以进入测试用例阶段。

## 发现

### P1 必须修改：同批 `fork` 会冻结 offset 换算前的占位时间

方案 §1 先以 `value=0` 存入，“全部操作执行完后”再换算。但 `fork` 操作在循环内立即调用 `resolveTime` 计算边界、检查跨界并生成冻结前史（`domain.ts:820-860`，`frozen` 在 `:846` 用 `t.start` 写死 `value`、清空 `anchor`）。

失败场景：一个批次先 put 事件 E（`anchor: A, offset: {years: 3}`），再 `fork` 以 E 为分叉点。fork 时 E 的 value 仍是 0，边界算在 A 的时刻，跨界检查和冻结前史都按 0 计算。换算之后 E 移到 3 年后，但冻结副本留在 0，`forkChangedCount`（`:302`）随即报告“前史已变化”。

改法二选一：遇到 `fork` 前先换算已有的待换算事件；或者禁止同批同时出现 offset 和 fork，并给出明确报错。

### P2 必须修改：只给 `offset` 不给 `kind` 时，事件会被当作 unknown

`timeSchema.kind` 默认 `unknown`（`domain.ts:10`）。事件 put 采用浅合并 `{...list[at], ...entity}`（`:736-737`），`time` 对象整体替换，不保留旧字段。模型最自然的写法 `time: {anchor: "a", offset: {years: -5}}` 解析后是 `kind=unknown`，`resolveTime` 返回 null（`:340-341`）。随后规则 a 报“没有可定位的时间”，但不会说明原因是缺少 `kind`，模型很可能反复重提。

改法：带 `offset` 且未给 `kind` 时默认 `exact`；显式给了 `unknown` 或 `window` 时，报错“offset 只用于 exact”。`window` 的 `end` 仍是小时数，方案没有给出 `endOffset`。需要写明 window 不支持 offset，或者补上对应输入。

### P3 必须修改：“同批再 put 不带 offset 以后者为准”会把只改其他字段的后续 put 变成时间 0

方案 §1 规定：之后同批再 put 同一事件且不带 `offset` 时，以后者为准（丢弃 offset）。

失败场景：第一条 op put E（`time: {kind: "exact", anchor: "a", offset: {days: 10}}`），第二条 op put `{id: "E", fact: "补充事实"}`。第二条没有 `time`，合并后 E 保留第一条的占位 `value=0`。按方案的规则，offset 被丢弃，E 最终停在锚点时刻。

改法：只有后续 put 带 `time` 字段时才覆盖或丢弃待换算的 offset。`delete` 同一事件时要移除待换算记录。这两种情况都要进入测试用例。

### P4 必须修改：父事件未定位时，新的报错路径会让模型无路可走

`validatePlanning` 在父事件起止未明确而子事件已定位时报“父事件范围尚未明确，请先保留为待定位事件”（`domain.ts:549-553`）。这个检查先于 `assertChronology` 执行。

失败场景 1：旧作品中父事件 P 为 unknown，AI 给新子事件 C 写了 offset。`validatePlanning` 要求 C 保持待定位；模型照做后，规则 a 又拒绝 C。只要 AI 不同时定位 P，就无法满足两条规则。

失败场景 2：`years` 日历，或 `fixed` 日历且 `hoursPerDay=null`，父事件 `duration=0`。此时父事件范围只有一点（`:541-548`，只有非 years 且 hoursPerDay 非空时才加一天），所有子事件必须恰好在父事件起点。两个兄弟子事件因此必然触发规则 b，而方案的改法提示“错开至少 1 小时”在这里做不到。

改法：在提案路径上把 `:552` 的报错改为“先给父事件定位并设置 duration 覆盖子事件”。规则 b 的提示也要补一句：子事件错开时，父事件要用 `duration` 覆盖它们。两种场景都要加测试。

### P5 必须修改：检查点对“全部世界事件”检查 a、b，会出现无法修复的阻塞和与方案自相矛盾的阻塞

`plotBlockers` 的结果在 `workflowView` 中每次读取都会重新计算（`story-workflow.ts:152-170`），`blockers.length` 非空时，世界线子键和 plot 环节立即变成 `review`（`:156,164`）。

- **冻结前史无法修改。** `worldEvents` 包含 `fork.events`（`domain.ts:295-299`）。冻结前史不能 put（`:507-513`、`:724-731`），也不能通过 mutatePlanning 改写（`planning.ts:390-403`）。源线旧数据里有重合的事件，分叉后冻结副本照样重合，这个阻塞项永远无法消除。必须把冻结事件之间的重合排除在外。
- **与“作者手工编辑不受影响”矛盾。** 方案目标写明面板手工编辑时，待定位和同一时刻仍允许。但作者在面板上故意设置两件同时发生的事，或保留待定位事件后，创作流程的世界线检查点会被阻塞，只能让 AI 改作者的数据。这与 `src/lib/prompts/story-workflow.ts` 中“不为通过检查覆盖作者已认可的规划”冲突。数据里没有事件来源标记，必须在方案中明确选择：只阻塞规则 b、提供作者确认豁免，或者接受这种行为并写入风险。
- **导入作品。** 导入流程按 docs/570、589 允许事件待定位，导入写入也不经过提案。导入作品之后启动创作流程时，会一次暴露大量待定位事件。方案说导入不在范围内，但这里实际改变了导入作品的行为，需要写进风险，或者把规则 a 限制在非导入数据上。
- **风险描述不准确。** 方案写“重新评审时会被阻塞”。实际上升级后，已通过的作品在打开流程视图时状态就会变成 `review`，不需要重新评审。风险段要按实际行为改写。

### P6 必须修改：世界线评审提示词仍写着“事件可以有待定时间”

`story-workflow.ts:327` 的 `coverageNote` 是：“事件可以有待定时间，但不允许全部待定位”。这与 §4 新增的阻塞项冲突，评审模型会继续按旧标准打分。方案 §5 只列了 `prompts/story-workflow.ts:11` 和工具描述，需要补上这一处。

### P7 必须修改：公历换算的回退条件不完整，fixed 日历的缺省单位会悄悄生效

- 有纪元时，参考点早于第一个纪元，`eraAt` 返回 -1，`civil` 返回 null（`worldline-layout.ts:199-204`）。方案的条件只写了“参考点已定位”，需要改成“`civil(参考点)` 非空，否则用平均值”。
- 运算顺序要写明：先把年和月加到年月上，再把日钳到当月最后一天，最后加日和时。例如 3 月 31 日减 1 个月是 2 月 28 日或 29 日。“年月为整数”时，`{years: 5, months: 1.5}` 这种整数和小数混合的输入怎么处理，也要写明。
- `fixed` 日历中 `hoursPerDay`、`daysPerMonth`、`monthsPerYear` 可以为 null。日历适配器把 null 当作“没有这个单位”（`worldline-layout.ts:178-183`，`hasMonths`/`hasYears` 为 false）。方案用 24/30/12 补上，会让 `{months: 1}` 在一个没有“月”的日历里换算成 30 天，界面上却显示不出月。建议日历缺少该单位时直接报错，提示改用已有单位。
- `years` 日历的公式与日历适配器一致（`displayDay = 1/365.2425`，`:185`），没有问题。
- offset 不保存，只保存换算后的相对小时数。锚点之后被移动时，公历“加 1 个月”不会重新按日历计算。这一点可以接受，但要写进方案。

### P8 建议：“改动的事件”要按 (line, id) 判断，并说明锚点连带的影响

- 分叉的冻结副本保留源事件 ID（`domain.ts:846-851` 只改了 `line`）。“每对只报一次”和祖先/后代判断要以 `line + id` 为键，否则分叉线和源线的同 ID 事件会互相干扰。
- “锚点移动带动的依赖事件也算”符合 C1，但有一个代价。截图中的作品有 22 个事件链式锚定。AI 只改根锚点的时间时，全部依赖事件都算改动，并且彼此重合，提案会被拒绝，AI 必须一次重排全部事件。拒绝信息最多列 10 条，模型要多轮才能看全。建议在拒绝信息末尾给出总数（如“共 N 处”），并把这种一次重排的情况列入测试。
- 只改 `fact` 或 `category`、不带 `time` 的 put，按定义不算改动。这一点正确，建议也写进测试，防止实现时误把整条 put 都算作改动。

### P9 建议：规则 c 只能拦住 `value === 0`，提案回执仍看不到解析后的时间

- 拦不住的情况：label 写“五年前”，offset 却写 `{hours: 1}`。规则 b 和 c 都能通过，事件排序也是明确的，但时间不准确。C1 要求“准确”，方案至少要把这一点列为残余风险。可选的补强是：label 能解析出数量和单位，又没有祖先关系时，检查换算后的差值与 label 符号相同、量级相近。
- 误拒的情况：没有 anchor、value 为 0、label 写“二十年后（主线开始）”，表示纪元零点就是主线开始。这是正确数据，但会被规则 c 拒绝。建议规则 c 只在有 anchor 时检查，或者在提示里写明可以改 label。
- 调研根因 2 指出“提案回执只回显操作，不回显解析后的时间”，方案没有处理。建议 `proposePlanning` 的回执（`planning.ts:589-597`）附上每个改动事件的 `treeTime` 和排序，让模型和作者在 askUserQuestion 确认时能看到实际时间。

### P10 建议：重合阈值与提示文字不一致，years 日历下“1 小时”说不通

规则 b 用 `< 1e-6` 判断重合，提示却写“错开至少 1 小时”。模型可以写 `{hours: 0.001}` 绕过检查。`years` 日历的数值单位是年，1e-6 年约 31 秒，这时提示“1 小时”没有意义。建议阈值按日历单位定义（例如 fixed/gregorian 取 1 小时，years 取 `1/ERA_YEAR_HOURS`），检查和提示文字使用同一个值。

### P11 建议：窗口事件要写清楚怎么处理

规则 a 只把“锚定到窗口”的事件算作待定位，窗口事件本身有 `start`，会被当作已定位，规则 b 也按它的下界比较。窗口表示起点不确定，与 C1 的“明确先后”有冲突。建议明确两点：AI 新建的事件是否允许使用 window；如果允许，是否必须与其他事件的下界错开。

### P12 建议：`includeSchema` 返回的 JSON Schema 里看不到 offset

`getNovelPlanning(includeSchema=true)` 返回 `z.toJSONSchema(planningSchema)`（`planning-tools.ts:44`）。offset 不进 `timeSchema`，模型在 schema 里看不到它，只能靠 conventions 文字。建议在 conventions 中给出完整的 JSON 示例，或在返回的 schema 中附上事件 put 的输入 schema。

### P13 建议：面板“采用提案”也会走新校验，报错文字面向模型

`apply-proposal` 动作调用 `applyPlanningProposal`（`desktop/handlers/novels/[id]/planning/route.ts:81-85`），按方案也会做时间校验。作者在面板上采用旧候选时，会看到写给模型的改法文字。这种行为可以接受，但方案要写明，并在测试中覆盖这个入口返回 400 和 `PLANNING_CHRONOLOGY`。

## 已确认没有问题

- **幂等分支。** `operationId = requestHash({execution, input})`（`planning-tools.ts:71-77`），内容不同就会得到新 ID。被拒绝的提案不会保存（`planning.ts:572-578` 在创建记录前抛错），模型改正后重提不会遇到 `OPERATION_CONFLICT`。升级前保存的旧候选在采用时会被拦下，方案的结论正确。
- **采用旧候选。** `pendingPlanningProposals` 已经过滤掉版本过期的候选（`planning.ts:650`），采用时 before 与提案时一致，校验结果是确定的。
- **面板手工编辑和导入写入。** 两者不经过 `assertChronology`。存储格式不变，现有 `tests/unit/planning-*`、`worldline-layout` 用例不受影响。`tests/` 中没有覆盖 `plotBlockers` 和世界线检查点的用例，需要按 P5、P6 新增。

## 结论

**需修改后通过。** 方向正确，能修复调研中的根因。P1–P7 必须在方案中修正后再进入测试用例审核：同批 fork、缺 kind、后续 put、父事件死锁、检查点对冻结前史和作者手工数据的阻塞、评审提示词冲突、换算回退条件。P8–P13 建议一并写明。
