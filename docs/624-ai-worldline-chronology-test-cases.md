# 624 · AI 世界线事件时间先后 测试用例

方案：`624-ai-worldline-chronology-plan.md`（修订 2）。数据全部为合成数据，不含真实作品内容。

## 单元：`tests/unit/planning-ai-chronology.test.ts`

### 相对时间 offset（方案 §1）

| ID | 场景 | 期望 |
|---|---|---|
| AC-01 | fixed 日历（24/30/12），无锚点 `offset:{years:-5}` | `value=-43200`，存储的 `time` 没有 `offset` 键 |
| AC-02 | fixed，锚点 A（value 100），`offset:{hours:4}` | 解析起点 104 |
| AC-03 | fixed，锚点 A（duration 48），`boundary:end`，`offset:{days:10}` | 解析起点 = A 起点 + 48 + 240 |
| AC-04 | fixed，自定义 `hoursPerDay:10,daysPerMonth:20,monthsPerYear:10`，`offset:{years:1,months:1,days:1,hours:1}` | `value=2000+200+10+1` |
| AC-05 | gregorian 有纪元，锚点在第五纪1349年1月31日，`offset:{months:1}` | 显示 1349年2月28日（月末截断）；`{years:1}` 从 1348-02-29 得 1349-02-28 |
| AC-06 | years 日历，`offset:{years:5,months:6}` | `value=5.5` |
| AC-07 | 同时给 `value` 与 `offset` | 抛错，信息含“只能给一个” |
| AC-08 | 锚点事件在同一批次后面才 put，且锚点本身也用 offset | 两者都正确换算 |
| AC-09 | 同一批先 put 带 offset，再 put 同一事件只改 title | 保留换算后的时间 |
| AC-10 | 不带 offset 的 put | 与修改前完全相同（`value` 原样） |
| AC-10a | `time:{anchor,offset}` 未写 kind | 取 exact 并换算；`kind:'unknown'` 或 `'window'` 带 offset 报“只用于 exact” |
| AC-10b | 同批先 put E 带 offset，再 put E 只改 fact | E 仍按 offset 换算；再 put E 带新 time（无 offset）以新 time 为准；delete E 后不报错 |
| AC-10c | 同批 put E（offset 3 年）后 fork 以 E 为分叉点 | 冻结副本时间 = 换算后时间，`forkChangedCount=0` |
| AC-10d | fixed 日历 `daysPerMonth:null`，offset 用 months | 报“没有月”；用 days 正常 |
| AC-10e | gregorian 有纪元，参考点早于第一个纪元，`{months:1}` | 用平均值（`ERA_YEAR_HOURS/12` = 730.485 小时），不抛错 |
| AC-10f | gregorian，从 3 月 31 日 `{months:-1}`；`{years:5,months:1.5}` | 前者得 2 月最后一天；后者用平均值 |

### 时间先后校验（方案 §2）

| ID | 场景 | 期望 |
|---|---|---|
| AC-11 | 新增事件不带 time（unknown） | `chronologyIssues` 报“没有可定位的时间” |
| AC-12 | 新增事件锚定到 unknown 事件 | 报待定位 |
| AC-13 | 两个新增兄弟事件同一锚点、同一 offset | 报“时间相同”，每对一次；相差 0.5 小时也报，相差 1 小时不报；years 日历相差 1 天不报 |
| AC-13a | 分叉线冻结副本与源线同 id 事件、冻结副本之间重合 | 不报 |
| AC-13c | 分叉线上新事件与冻结的分叉点同刻 | 报时间相同 |
| AC-13d | 新 window 事件下界与另一事件同刻 | 报时间相同；下界错开则不报 |
| AC-13e | years 日历父事件 duration=0，两个子事件 | 提案被拒（父范围只有一点，子事件不能错开），信息含 duration |
| AC-13b | 新子事件挂在未定位父事件下 | 提案报 PLANNING_CHRONOLOGY，信息含“给父事件定位并用 duration 覆盖” |
| AC-14 | 子事件起点等于父事件起点 | 不报 |
| AC-15 | `label:"五年前"`、锚点、`value=0` | 报 label 矛盾；`label:"覆灭当夜"` 不报；无锚点 `value=0` `label:"二十年后"` 不报 |
| AC-16 | 旧数据已有两个同刻事件，本次只新增一个不同时刻的事件 | 不报旧重合 |
| AC-17 | 修改锚点事件的时间，使依赖它的旧事件与另一事件重合 | 依赖事件算改动，报重合 |
| AC-18 | 只改事件 title/fact | 该事件不算改动（即使旧数据待定位） |
| AC-18a | 只改根锚点 time.value，使 22 个链式依赖事件与 22 个固定事件全部重合 | 报错信息列 10 条并写“共 N 处” |
| AC-18b | 只改 duration / 只改 label | 只改 duration 时依赖它 end 的事件算改动；只改 label 的事件算改动（time 变化）但不报错（若无其他问题） |
| AC-18c | label 正反例表 | “五年前”“后十日”“次年正月”“两个时辰后”命中；“覆灭当夜”“三月初一”“腊月外门小比”不命中 |
| AC-18d | offset 键拼写错误 `{year:1}` | 报“只能包含” |
| AC-19 | 调研现场结构的合成复刻（30 事件，全部锚定、value 省略） | 报待定位与重合，`assertChronology` 抛 `PLANNING_CHRONOLOGY`，信息含 offset 改法，最多 10 条 |
| AC-20 | 同一复刻改用 anchor+offset 写出各自时间 | 无问题；按解析起点排序后与预期故事顺序一致、严格递增 |

### 检查点（方案 §4）

| ID | 场景 | 期望 |
|---|---|---|
| AC-21 | `plotBlockers` 对有重合/单个待定位的数据 | 结果与修改前一致（不新增阻塞项） |
| AC-21b | 评审材料（含分叉线） | 事件按解析起点排序、显示换算后时间与 label；开头列出时间相同的事件与处数（冻结副本之间的重合不列）；coverageNote 含“blocking”，不再含“可以有待定时间” |

## 集成：`tests/integration/planning-ai-chronology.test.ts`（PGlite + 迁移，参考 `story-navigation-refresh.test.ts`）

| ID | 场景 | 期望 |
|---|---|---|
| AC-24 | `proposePlanning` 提交 unknown/同刻事件 | 抛 `PLANNING_CHRONOLOGY`，不写 `PlanningProposal` 行 |
| AC-25 | `proposePlanning` 提交 anchor+offset 正确事件（含负 offset 与 boundary:end），再 `applyPlanningProposal` | 回执 `timeline` 按时间排序、含 order 与时分；采用成功；存储事件时间与回执一致、无 `offset`、严格递增 |
| AC-26 | 直接写入一份旧式不合格提案行（模拟修改前留下的候选），`applyPlanningProposal` | 拒绝，规划版本不变 |
| AC-26a | 面板 POST `action:'apply-proposal'` 采用旧式不合格候选 | 400，code `PLANNING_CHRONOLOGY` |
| AC-27 | 面板 `mutatePlanning` 新增 unknown 事件和同刻事件 | 成功（手工编辑不受影响） |
| AC-28 | `createPlanningTools().proposeNovelPlanning.execute` 不合格提案 | 返回 `{ok:false}`，message 含改法 |

## 静态

| ID | 场景 | 期望 |
|---|---|---|
| AC-29 | `getNovelPlanning` conventions.time、`proposeNovelPlanning` 描述、`timeSchema` describe、创作流程提示 | 都说明 `time.offset` 与“明确且互不相同的时间” |

## 回归

- 全量 `npm test`（Node 24），与修改前基线对比，新增失败为 0。
- `npm run typecheck`（或项目的 tsc 命令）通过。

## 真实目标系统

- 隔离根 + 真实模型（参考 position-616 驱动的最小根做法），在真实 Electron 应用中让 AI 对话为新作品搭建世界线（至少 8 个事件，含前史与故事期间事件），作者同意采用。
- 读回 `PlanningDocument`：全部事件已定位、同线起点两两不同（父子除外）、顺序与模型描述的故事顺序一致；截取世界线面板事件表截图，确认不再全部叠在同一时刻。
- 记录模型被拒次数与最终提案；证据放隔离目录，不含 Key。
