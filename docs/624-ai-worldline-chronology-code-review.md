# 624 · AI 世界线事件时间先后 代码审核

审核对象：`src/lib/planning/time-offset.ts`、`src/lib/planning/chronology.ts`（新增），`domain.ts`、`services/planning.ts`、`services/story-workflow.ts`、`ai/planning-tools.ts`、`prompts/story-workflow.ts`、`prompts/chat-system-compact.ts` 的本特性改动，以及 `tests/unit|integration/planning-ai-chronology.test.ts`。依据：`624-ai-worldline-chronology-plan.md` 修订 2。

运行结果（Node v24.18.0，单文件）：

- `node --import tsx --test tests/unit/planning-ai-chronology.test.ts`：32/32 通过。
- `node --import tsx --test tests/integration/planning-ai-chronology.test.ts`：7/7 通过。
- 另写探针脚本（`/tmp/rv624/probe*.ts`，未入库）验证下文结论。

## 结论

**需修改后通过。** C1 必须修改，会让大时间尺度（仙侠/宇宙纪年常见的十万、百万年）上的“时间相同”检查失效，提示里“至少错开 1 小时/1 天”的承诺也不成立。其余为建议项。

## 发现

### C1 必须修改：碰撞容差按 `1e-9 × |起点|` 计算，起点数值大时检查失效

位置：`src/lib/planning/chronology.ts:59`

```ts
const limit = gap - 1e-9 * Math.max(1, Math.abs(placed[i].t));
```

容差随起点线性增长。fixed 日历（默认 24/30/12）一年为 8640 小时，起点在 10 万年前约为 8.64e8，容差为 0.86 小时，limit 只剩 0.14 小时。到 100 万年前（8.64e9），容差 8.64 大于间隔 1，limit 变成负数，完全相同的时间也不报。years 日历的间隔是 1/365.2425 ≈ 0.00274，|t| 超过约 274 万年后同样失效。

探针结果（`probe2.ts`，在 `a` 的同一时刻或相差半小时处新增 `b`，打印 `chronologyIssues().total`）：

| 场景 | 同一时刻 | 相差 0.5 小时 |
|---|---|---|
| fixed，1 万年前 | 1 | 1 |
| fixed，10 万年前 | 1 | **0**（应为 1） |
| fixed，100 万年前 | **0**（应为 1） | 0 |
| years，300 万年前 | **0**（应为 1） | — |

双精度在 8.64e9 附近的舍入误差约为 2e-6，1e-9 的相对容差比实际需要大了约 4 个数量级。方案 Q4 原文就写的是 `1e-9 × max(1, |起点|)`，代码照抄了方案，所以方案本身需要一起改。

改法：容差应远小于间隔，并且按机器精度增长，例如 `limit = gap - Math.max(gap * 1e-6, 16 * Number.EPSILON * Math.abs(t))`。同时修订方案 Q4，并补测试：fixed 日历 100 万年前的同刻事件必须报，years 日历 `10 + 1/365.2425` 不报（保留 Q4 原有场景）。

### C2 建议：回执 `timeline.order` 不计分叉线的冻结前史

位置：`src/lib/services/planning.ts`，`proposalTimeline` 中的 `after.events.filter((e) => e.line === world.id)`

方案 §3 要求 `order` 是“该事件在同线全部已定位事件中的名次”。`data.events` 不含 `fork.events`，所以分叉线上的排名漏掉了冻结前史。场景：分叉线 `fk` 有 3 个冻结事件，AI 在分叉点之后新增 1 个事件，回执给出 `order: 1`，应为 4。`chronology.ts` 的碰撞检查用的是 `worldEvents`，两处口径不同。

改法：改用 `worldEvents(after, world.id)`。另外，多条世界线的行合并后只按 `start` 排序，而各线日历不同，行里也没有线 ID，模型无法分辨。建议每行加 `line`，或按线分组。

### C3 建议：改法示例“次年三月 {years:1,months:2}”只在参考事件位于正月时成立

位置：`src/lib/planning/chronology.ts:131`（`HINT`）

“次年三月”是绝对月份，`offset` 是相对量。参考事件在五月时，`{years:1,months:2}` 得到次年七月。这条提示会在每次拒绝时发给模型，模型照抄就会写出错的时间，而 C 规则拦不住（时间已经不同于锚点）。方案原文用的是 `months:…` 占位。

改法：换成不依赖参考月份的例子，例如“次年同月 {years:1}”“三个月后 {months:3}”，或写明“次年三月（参考事件在正月）”。

### C4 建议：`PLANNING_PARENT_RANGE` 改写后的报错不指明是哪个父事件

位置：`src/lib/planning/chronology.ts:140-144`；`src/lib/planning/domain.ts:551-554`

`validatePlanning` 这条检查的原文“父事件范围尚未明确，请先保留为待定位事件”没有事件标题，`assertChronology` 改写后也没有。一次提案有 30 个事件时，模型只能猜是哪个父事件。`PLANNING_OUTSIDE_PARENT` 的原文带有子、父标题，没有这个问题。

改法：手工路径文字不变的前提下，在 `PlanningError` 上附带子、父标题（例如可选字段 `detail`），由 `assertChronology` 拼进 AI 报错；或在 `assertChronology` 中自行找出未定位的父事件。

### C5 建议：Q6“锚点在 fork 之后才创建”在 fork 源线上走不到，也没有测试

位置：`src/lib/planning/domain.ts`，`convertOffsets` 中 `if (event.time.anchor && !findEvent(...)) return;`

探针 `probe.ts` 场景 2：源线 `w` 上 put `e`（锚点 `z` 尚不存在，带 offset），然后 fork `w`，再 put `z`。fork 操作在冻结前史时对源线事件调用 `resolveTime`，直接抛出 `PLANNING_INVALID “事件‘后锚’的时间参考已不存在”`，延后换算的分支根本到不了。这是 fork 原有的约束，不是新代码出错，但方案 §1 的 Q6 描述没有限定条件，测试用例里也没有对应条目。

改法：在方案里注明 Q6 只适用于不是 fork 源线的事件，并补一条测试（其他线上的事件锚定在 fork 之后才创建的事件，最终换算正确）。

### C6 建议：测试缺口

- AC-26a（面板 POST `action:'apply-proposal'` 返回 400 `PLANNING_CHRONOLOGY`）没有实现。`desktop/handlers/novels/[id]/planning/route.ts` 的 `errorResult` 会把 `PlanningError` 映射为 400，读代码看是对的，但缺少用例。
- AC-21b 要求 coverageNote 含“blocking”。AC-29 只断言不再出现“事件可以有待定时间”，没有断言新文字。
- 提案快照不被修改、重复采用结果一致的回归测试缺失。探针 `probe.ts` 场景 1 已验证：同一 `ops` 数组连续 `applyPlanningOperations` 两次，JSON 不变，两次结果都是 124。原因是 `z.record` 解析会生成新对象，`takeOffset` 也先复制 `time` 再改。这一点依赖 zod 的实现细节，值得用测试固定下来。
- 重复提交同一提案（幂等分支）的回执不带 `timeline`，没有测试。

### C7 建议：label 相对时长词表与方案不一致

位置：`src/lib/planning/chronology.ts:82`

方案 §2c 的固定词是“半年”，代码是“半年后”（“半年前”由第一条正则覆盖）。代码的写法更不容易误报（“半年间”不算相对时长），建议改方案，不改代码。

## 已核对、未发现问题

- **调用方输入不被修改**：见 C6 中的探针。`proposePlanning` 保存的 `input` 和 `applyPlanningProposal` 读回的快照，都经 `applyPlanningOperations` 内部的 `z.array(operationSchema).parse` 生成新的 `value` 对象。`takeOffset` 先复制 `time` 再修改，原始 `time` 不被改写。采用时版本必须与提案时一致（`expectedVersion`），换算结果确定，重新应用快照结果相同（AC-25 已覆盖带 offset 快照的采用）。
- **循环导入**：`domain.ts` 末尾 `export … from "./chronology"`，`chronology.ts` 只在函数体内使用 `domain` 的导出，模块顶层不访问。分别先导入 `chronology` 和先导入 `domain`，两种顺序都能正常加载（`/tmp/rv624/imp1.ts`、`imp2.ts`）。
- **`convertOffsets` 的顺序与环**：`visit` 先递归处理锚点，再换算自身（AC-08 覆盖反序创建）。互为锚点的两个待换算事件不会死循环：`seen` 截断递归，`resolveTime` 的环检查在 `try` 中被吞掉，`base` 变为 null，最后由 `validatePlanning` 报“时间依赖形成环：A”（`probe3.ts`，gregorian 日历）。
- **碰撞扫描**：按起点排序后内层循环按差值提前结束，每对只报一次。祖先/后代排除、冻结对排除、`only` 过滤（两个都未改动的旧事件不报）都符合 §2。唯一的问题是 C1 的容差。
- **改动检测**：`line+id` 作键，比较 `time/parent/duration` 和解析后的起止，锚点移动和 duration 改动带动的事件都算改动（AC-17、AC-18b），只改文字的不算（AC-16/18）。
- **错误码映射**：`PLANNING_PARENT_RANGE`、`PLANNING_OUTSIDE_PARENT` 仅在 `assertChronology` 中改写，手工路径仍抛原文字。路由 `errorResult` 对任意 `PlanningError` 返回 400 和 `code`。`src/` 中没有其他代码依赖 `PLANNING_INVALID` 这个 code。AI 工具的 `run` 把 `message` 原样返回给模型（AC-28）。
- **评审材料**：有时间的事件按起点升序，待定位事件排最后，相同时间保持原序。`treeTime(t, precision, false)` 中第三个参数 `false` 表示显示年份，所以跨年事件不会看起来像同一天。时间相同的事件列在每条世界线标题之后（AC-21b）。
- **提示文字与行为一致**：`conventions.time` 中“子事件可与父事件同起点”“label 写了时差而时间与参考事件相同会被拒绝”“不能同时写 value”都与代码一致。唯一例外是“相差至少 1 小时/1 天”在 C1 的场景下不成立。
