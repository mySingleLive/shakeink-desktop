# 624 · AI 创作的世界线事件必须有明确先后 技术方案（修订 2）

调研见 `624-ai-worldline-chronology-research.md`。要求 R1、约束 C1 同调研文档。修订 1 按 `624-ai-worldline-chronology-plan-review.md` 的 P1–P13 修改；修订 2 按 `624-ai-worldline-chronology-cases-review.md` 的 Q1–Q13 修改，对应处标注。

## 目标

AI（创作流程或 AI 对话）通过 `proposeNovelPlanning` 新增或改动的每个世界线事件：

1. 有可定位的时间（解析后起点不为空）；
2. 与同一世界线上其他事件（含分叉线的冻结前史）的起点相差至少一个最小间隔（自身的祖先/后代除外：子事件可以从父事件起点开始）；
3. 有锚点时，时间与 `label` 写的相对时间不矛盾。

不满足就拒绝提案，返回逐条原因、总数和改法，模型重提。作者在面板手工编辑不受影响（待定位、同一时刻仍允许）。

## 方案

### 1 相对时间输入 `time.offset`（新增 `src/lib/planning/time-offset.ts`，`domain.ts` 调用）

- 事件 put 的 `value.time` 可带 `offset: {years?, months?, days?, hours?}`（有限数，可负，可小数），表示相对参考点的量：有 `anchor` 时是锚点的 `boundary` 端点，没有时是零点。
- 规则（P2）：
  - `offset` 与 `value` 不能同时给；
  - 带 `offset` 未给 `kind` 时，`kind` 取 `exact`；显式 `unknown` 或 `window` 时报错“time.offset 只用于 exact 事件”。window 仍用小时数 `value/end`。
- 处理顺序（P1、P3）：`applyPlanningOperations` 遇到事件 put 时取出 `offset`，记为“待换算”，先以 `value=0` 存入。以下时刻按锚点依赖顺序换算全部待换算事件（锚点在同一批后面才创建也能用）：遇到 `fork` 操作之前，以及全部操作执行完后、`validatePlanning` 之前。同批后续 put 同一事件：带 `time` 时替换待换算记录（新 time 自带 offset 则重新记录，否则丢弃），不带 `time` 时保留；`delete` 同一事件时丢弃。存储格式不变，不保存 `offset`。
- 换算按事件所在世界线的日历（P7）：
  - `fixed`：年 = `monthsPerYear × daysPerMonth × hoursPerDay`，月、日同理。offset 用到日历没有的单位（相关字段为 null）时报错“该世界线日历没有‹月›，请改用‹已有单位›”。
  - `gregorian`：参考点在公历框架内能取到日期（有纪元时不早于第一个纪元，或 epoch 可解析），且 `years`、`months` 都是整数时，先把年、月加到年月上，再把日钳到当月最后一天（3 月 31 日减 1 个月得 2 月 28/29 日），再加 `days×24 + hours`。否则全部用平均值：年 = `ERA_YEAR_HOURS`，月 = 年/12，日 = 24。
  - `years`（数值单位为年）：`years + months/12 + days/365.2425 + hours/ERA_YEAR_HOURS`。
  - offset 只在写入时换算一次。之后移动锚点，事件按保存的小时差跟随，不再按日历重新计算。
  - 锚点未定位时 offset 按平均值换算成相对小时数保存；事件本身仍未定位（`resolveTime` 为空），由 §2 规则 a 拒绝（Q12）。
  - 换算前锚点尚不存在（同批后面才创建、而中间有 fork）时保留待换算，等下一次换算（Q6）。分叉源线上的这种事件会先被 fork 自身的“时间参考已不存在”拒绝，所以只对其他世界线有意义（代码评审 C5）。
- 手工面板不发送 `offset`，行为不变。

### 2 时间先后校验 `chronologyIssues(before, after)`（`domain.ts`，纯函数）

- 事件以 `line + id` 为键（P8）。冻结前史（`fork.events`）本身不算改动；两个冻结事件之间的重合不报，冻结事件与分叉线上的新事件之间照常比较（P5、Q2）。
- 改动的事件：`after.events` 中 `before` 没有的，`time/parent/line/duration` 有变化的，或解析后起止有变化的（锚点移动带动的依赖事件也算）。只改 `fact/title/category` 的 put 不算。
- 最小间隔（P10）：`years` 日历为 1 天（`1/365.2425`），其他日历为 1 小时。检查和提示都使用这个值；比较时容差 `min(间隔×1e-6, max(间隔×1e-9, 16ε×|起点|))`：只吸收浮点误差，且不超过间隔的百万分之一，远古数值也须错开整段间隔（Q4，代码评审 C1）。
- 对每个改动的事件检查以下规则：
  - **a 待定位**：解析起点为空 →“‹标题›没有可定位的时间”。原因是锚点或父事件未定位时，提示一并修订锚点或父事件。
  - **b 同一时刻**：同线另一非冻结事件起点相差不到最小间隔，且两者不是祖先/后代 →“‹A›与‹B›时间相同”。同一对只报一次；两个都未改动的旧事件之间的重合不报。window 事件按下界参与比较（P11）。
  - **c 与 label 矛盾**（P9）：有 `anchor`、解析起点等于锚点端点，且 `label` 含相对时长 →“‹标题›的 label 写了‹片段›，时间却与参考事件相同”。相对时长指以下任一写法：
    - 数字或汉字数，加 年/个月/月/天/日/周/个时辰/时辰/小时/刻/分钟，再加 前/后；
    - 前/后/过，加数量和单位；
    - 次年、翌年、次日、翌日、第二天、隔日、半年后（代码评审 C7）。
- 接口（Q1）：`chronologyIssues(before, after) → {issues, total}`；`assertChronology(before, build: () => PlanningData) → PlanningData`，在 `build` 内调用 `applyPlanningOperations`，以便改写父事件报错；`timeCollisions(data)` 返回全部重合对，供评审材料使用。
- `assertChronology`：有问题时抛 `PlanningError("PLANNING_CHRONOLOGY", …)`，最多列 10 条并写“共 N 处”（P8）。后附改法：

  > 每个世界事件须有明确且互不相同的时间：用 time.anchor 指向参考事件、time.offset 写相对量（五年前 {years:-5}；两个时辰后 {hours:4}；次年三月 {years:1,months:…}），label 只用于显示，不参与排序；同时发生的事件按因果先后至少错开‹最小间隔›；子事件错开时，父事件用 duration 覆盖它们。
- 父事件未定位时报错（P4、Q1）：`validatePlanning` 的这条检查改用专门的 code `PLANNING_PARENT_RANGE`（文字不变）。`assertChronology` 按 code 识别，改报 `PLANNING_CHRONOLOGY`：“子事件的父事件没有定位：请在同一提案中给父事件定位，并用 duration 覆盖子事件”。手工路径报错文字不变。父事件 duration=0 且日历无“日”时范围只有一点（P4 场景 2），提示同样适用。

### 3 接入（`src/lib/services/planning.ts`）

- `proposePlanning`：`applyPlanningOperations` 之后调用 `assertChronology(current.data, next)`。重复提交同一提案走幂等分支，不变。
- 回执（P9、Q8）：附 `timeline`，每个改动事件一项 `{order, id, title, time}`：`order` 是该事件在同线全部已定位事件中的名次，`time` 用 `createCalendarAdapter(world.calendar).treeTime(start, 'hour')` 生成，所以显示到时分。各项按解析起点排序，模型在 askUserQuestion 中照此列给作者。重复提交同一提案走幂等分支，回执不附 `timeline`。
- `applyPlanningProposal`（AI 工具和面板“采用提案”共用）：调用 `mutatePlanning(scope, snapshot, { chronology: true })`，提交回调里在 `applyPlanningOperations` 之后做同样校验。升级前留下的不合格候选在采用时被拒（面板返回 400 `PLANNING_CHRONOLOGY`，文字说明需让 AI 重新提出，P13）。
- 面板手工 `mutatePlanning(scope, body)` 不带选项，不校验。

### 4 检查点（`src/lib/services/story-workflow.ts`）

`plotBlockers` 不改（Q3）。时间相同不作为结构阻塞项，否则作者有意安排的同时事件会让流程卡死，导入作品也会立即卡住。旧作品由评审模型拦下：

- `plotReviewMaterial`：事件按解析起点排序，待定位排最后，每条显示日历换算后的时间并附 label。用 `timeCollisions` 在材料开头列出“时间相同的事件（共 N 处）：‹A›与‹B›…”，评审模型能看到真实顺序和重合。
- `coverageNote`（P6、Q7）改为：“事件须按时间先后排列；出现时间相同的事件（材料开头已列出）时，作为 blocking 问题指出，并建议用 time.anchor+time.offset 排出先后，除非作者已明确说明这些事件同时发生。少量待定位事件可以接受，但不允许全部待定位。”评审给出 blocking 后检查点不通过，AI 按既有改进流程修订；修订时改动的事件再按 §2 校验。

截图中的作品因此在评审时被拦下。作者明确说明同时发生时，评审可以放行。

### 5 提示（P12）

- `getNovelPlanning.conventions.time` 补充 `time.offset` 用法、完整 JSON 示例，以及“每个事件时间明确且互不相同、label 不参与排序、不合格提案会被拒”。`proposeNovelPlanning` 描述补一句同样的话。
- `timeSchema` 的 describe 说明可用 `offset`。`offset` 不进 `timeSchema`，存储不保存。
- `src/lib/prompts/story-workflow.ts:11`：在“先世界线（客观事实与时间）”后补“每个事件用 anchor+offset 给出明确且互不相同的时间”。

## 不在范围

- 小说导入的时间整理（docs/570/589）不经过提案，不改。
- 不自动修复已有作品数据。已有作品由检查点暴露，AI 按改法修订。
- 不改 UI。

## 风险与兼容

- 弱模型可能多次被拒。拒绝信息逐条给出改法和总数；有了 `offset`，不必自己换算小时。
- 检查点（Q3）：结构阻塞项不变，已通过的检查点不会因升级而改变状态。只有重新评审时，评审模型才会按新材料拦下时间相同的事件。
- 残余风险（P9）：label 写“五年前”，offset 却写 `{hours:1}`，顺序明确但数值不准，规则 b、c 都拦不住。label 的参照可能是故事“现在”而不是锚点（如“八百年前”锚定在上古大战之后），应用无法可靠比较符号。这类问题交给评审材料，评审模型能同时看到换算后的时间和 label。
- 存储格式和面板编辑不变。旧候选在采用时被校验。

## 测试

见 `624-ai-worldline-chronology-test-cases.md`。

## 代码评审处理（`624-ai-worldline-chronology-code-review.md`）

| 项 | 处理 |
|---|---|
| C1 远古数值容差过大 | 改为上限为间隔百万分之一的容差；单元测试 `C1` 覆盖 10 万年、100 万年（fixed）与 300 万年（years） |
| C2 timeline 名次漏算冻结前史、缺 line | 名次按 `worldEvents` 计算（含冻结前史），只列非冻结事件；每行带 `line`；集成测试覆盖分叉线 |
| C3 提示示例“次年三月”易误用 | 改为“三天后 {days:3}；次年 {years:1}” |
| C4 父事件未定位提示未点名 | 保留：`validatePlanning` 报错点没有子/父标题，提示已说明“给父事件定位并用 duration 覆盖子事件”；记为后续改进 |
| C5 Q6 适用范围 | 方案 §1 补注 |
| C6 缺测试 | 补：重复提案回执无 timeline、同一提案重复采用幂等、coverageNote 含 blocking。面板路由 400 映射沿用 `route.ts` 的 `PlanningError→400`（采用走同一服务函数，AC-26 覆盖），未单独起路由测试：路由依赖 `auth()` 会话，测试夹具不提供 |
| C7 “半年”写法 | 方案改为“半年后”，与代码一致 |
