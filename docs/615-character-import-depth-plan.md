# 615 · 导入作品：角色大五人格推导与重要角色深度分析 技术方案（第 2.1 版）

来源：`docs/615-character-import-depth-research.md`；第 1 版审核 `docs/615-character-import-depth-plan-review.md`（不通过，15 条）。

用户决定（2026-11-29）：
- **重要角色**：主角总是重要；配角命中占比 ≥ 8%，反派命中占比 ≥ 4%。
- **时长**：质量优先。角色步骤时长如实测量和报告，超过 docs/246 的 5 分钟不作为失败条件，也不为压时长减少分析深度。

## 0. 第 1 版审核的处理

| 审核条目 | 处理 | 位置 |
|---|---|---|
| 1 高 输出截断 | 重要角色的请求设显式输出上限 32768；角色请求也接受「输出未完整结束 / 无法解析 JSON」后的一次带提示重发 | §2.3、§3.7 |
| 2 高 5 分钟 | 用户选质量优先；E2E 记录关键路径（每次调用的开始/结束），如实报告 | §5、§6 |
| 3 中 其他提示文字 | 同时改 `novel-import-ai-payload.ts:217` 的「不猜……人格分数」 | §2.1 |
| 4 中 补发提示不点名五维 | 服务端标签表加入 v2 角色字段，`bigFive` → 性格五维；主进程标签白名单同步 | §2.2 |
| 5 中 分段也必填 | 分段请求五维可选，只有单次请求和汇总请求必填 | §2.2 |
| 6 中 载荷预算 | 草稿总长 ≤ ⌊budget/2⌋，汇总单元 ≤ budget − 草稿长度；发送前用 `requestFits` 和 `assertImportPayloadBudget` 自检 | §3.4 |
| 7 中 JSON 字段整项丢弃 | 数组按项从尾部删减，不整项丢弃 | §3.4 |
| 8 中 目录缺草稿引用的角色 | 汇总请求目录加入草稿 `relationships[].characterId` 指向的已选角色 | §3.6 |
| 9 中 失败/跳过/暂停不停其他段 | 每个任务记录自己的分段操作 ID；一段失败即取消其余；汇总前检查跳过与停止 | §3.6 |
| 10 中 判定口径 | 采用用户阈值；判定时忽略长度 < 2 的名称/别名；E2E 报告第一卷重要角色名单 | §3.1、§6 |
| 11 中 现有测试 | 列出需补五维的服务链测试；fixture 的角色结果默认带五维；新增真链发布读回用例 | §6 |
| 12 低 代理对 | 按码点截断；`entityTargetSchema` 对草稿字符串校验 `isWellFormed()` | §3.4、§3.5 |
| 13 低 复制角色无五维 | 写明取舍：只从资料复制、正文没有出场的角色不调用模型，不推定五维 | §1 |
| 14 低 重试重跑全部分段 | 不缓存草稿，接受重试成本；写明 | §3.6 |
| 15 低 名额无优先级；预计算阻塞 | 名额等待队列分两级，汇总与分段优先；命中数按 16 个候选一片让出事件循环 | §3.7 |

## 0b. 第 2 轮审核的处理（修改后通过）

| 审核条目 | 处理 | 位置 |
|---|---|---|
| R1-3 剩余 主进程重发提示「无依据的字段省略」 | 需要五维的请求，`importEntity` 的重发提示追加「bigFive不属于可省略字段，必须依据原文言行推定五项」 | §3.7 |
| R1-4 剩余 标签与匹配 | 服务端标签：`bigFive` 固定为「性格五维」（与角色面板一致），其余 v2 字段取 `novel-import-field-labels.ts`；`:911` 的字段判断改用 `importFactFields('character',2)` | §2.2 |
| 新 1 中 单个 arcStage 过长 | 压缩先截短每项内部的文字（description、changes 的 before/after、markers），再逐项删除；单元测试断言压缩结果总能通过 `entityTargetSchema` | §3.4 |
| 新 2 中 失败后兄弟段仍发送 | 每个任务一个 `aborted` 标记；取得名额后、发重发前都检查，已中止则不发 | §3.7 |
| 新 3 中 分段的五维提示 | 保留原 `characterProfileFeedback.bigFive`（结构错误时用）；新增 `bigFiveRequired`（缺失时用） | §2.2 |
| 新 4 中 名额池接线 | `importEntity` 增加可选参数 `{slots, halted, skipped}`（与 `importSettings` 同法）；跳过时抛普通 `Error('清单项目已跳过')`，不抛 `AbortError`；`stop` 同时让名额池拒绝全部等待者 | §3.7、§3.8 |
| 新 5 低 码点与 UTF-16 | 按码点截断，但以 UTF-16 `.length` 判断上限（截到 `.length ≤ 上限` 为止） | §3.4 |
| 新 6 低 截断重发次数 | E2E 每次请求记录 `finishReason`、输出 token 数和第几次尝试 | §6 |
| 新 7 低 单段 | 字数未超但个数超 `maxUnits` 时 k 至少为 2 | §3.2 |

## 1. 范围

| 文件 | 改动 |
|---|---|
| `desktop/core/novel-import-character-depth.ts`（新） | 纯函数：命中统计、重要角色判定、分段切分、汇总单元选择、草稿压缩、五维完整判定。 |
| `desktop/core/novel-import-semantics.ts` | `ImportSemanticRequestFields.entityTarget` 增加可选 `depth` / `segment` / `drafts`。 |
| `desktop/core/novel-import-ai-payload.ts` | 改写五维与长度要求（两处）；新增 `<character-depth-contract>`。 |
| `desktop/service/novel-import-ai.ts` | `entityTargetSchema` 接收并校验新字段；单次/汇总结果缺完整五维进入结构纠错；五维纠错提示与字段标签；重要角色请求的输出上限。 |
| `desktop/main/novel-import.ts` | `importEntity` 抽出请求构建与执行；重要/分段/汇总路径；角色步骤共享调用名额（两级）；重要角色先开始；角色请求接受截断后的一次重发。 |
| `tests/fixtures/novel-import-prompt-golden.json` | 角色 entity 提示词哈希重新生成。 |

不改：角色清单识别、`roleType` 判定、关系/引文校验规则、发布映射（`novel-import-publish.ts:116` 已写入 `bigFive`）、角色面板、场景/物品/世界观导入。

取舍：作者只勾选了资料来源、正文中没有出场的角色（`novel-import.ts:1827` 直接复制）不调用模型，所以不推定五维，面板仍显示「未评估」。

## 2. 大五人格

### 2.1 提示词

`characterProfileContract`（`novel-import-ai-payload.ts:190`）：

- 「不造身高体重、人格分数或成长阶段」改为「不造身高体重或成长阶段」。
- `bigFive` 一句改为：

  > bigFive解码后是同时含openness/conscientiousness/extraversion/agreeableness/neuroticism五项0–100整数的对象。五维是依据本角色在原文中的言行、对白、心理活动和他人评价推定的性格骨架，原文不必直接写出分数：先写personality与personalityTags，再据其推定并互相印证（谨慎自律→尽责性高，多疑→宜人性低，寡言→外向性低，易惊惧→神经质高）；有明确倾向的维度要拉开距离，不给五项全50；只有某一维度在原文中确无线索时才给50。

  是否必填由 §3.5 的深度契约和本句之后的一句说明：普通请求与汇总请求写「bigFive必填」，分段请求写「本段线索不足时可省略bigFive」。
- 增加文本长度上限（与 `character-schema.ts:50-78` 一致）：age/gender/height/weight/build/faceShape 各 50 字，occupation 100 字，habits/catchphrase 各 500 字，dialogueStyle/sampleDialogue 各 1000 字，personality/appearance/clothing/tastes/desires/fears/abilities 各 2000 字，backstory/growthArc 各 5000 字；relationships 最多 50 项、每项 description 最多 500 字。只写进提示词，不新增校验。

`<character-import-contract>`（`:217`）：「未知可选值省略，不猜默认年龄、性别或人格分数」改为「未知可选值省略，不猜默认年龄或性别；bigFive按角色原生字段契约依据言行推定」。

其余「未知可选字段省略」的通用句（`:191`、`:202`、`:213`）不改：五维已在契约里写明必填，不再属于「未知可选」。

### 2.2 服务端校验

1. `profileArtifact` 的 `superRefine`（`novel-import-ai.ts:573`）：`validateImportSemanticArtifact` 通过后，若请求需要五维（`characterEntityRequest(request) && !request.entityTarget?.segment`），再检查 `importBigFiveComplete(item.facts.bigFive)`；不完整则 `ctx.addIssue({path:['facts','bigFive'],message:characterProfileFeedback.bigFiveRequired})`。
2. `importBigFiveComplete(raw:string|undefined):boolean`：JSON 解码后必须是普通对象，五个键都存在且是 0–100 整数，不允许其他键。
3. 保留 `characterProfileFeedback.bigFive`（结构错误，分段与非分段共用），只把末尾「未知省略，不造默认分数」改为「依据原文言行推定」。新增 `characterProfileFeedback.bigFiveRequired`（五维缺失或不完整，只用于需要五维的请求）：

   > bigFive必须为JSON字符串，解码后为同时含openness/conscientiousness/extraversion/agreeableness/neuroticism五项0–100整数的对象，不能省略、为null或缺项；依据原文言行推定，有倾向的维度拉开距离

4. 字段标签（`:905-917`）：`artifacts.N.facts.<键>` 现在只识别 v1 字段。加入 v2 角色字段的中文标签（`bigFive` 固定为「性格五维」，与角色面板一致；其余来自 `desktop/shared/novel-import-field-labels.ts`），并把 `:911` 的字段判断从 `IMPORT_SEMANTIC_FACT_FIELDS.character` 改为 `importFactFields('character',2)`，主进程 `ENTITY_FIELD_LABELS`（`main/novel-import.ts:184`）同步加入这些标签，这样第二次重发的提示能写出「请核对性格五维的字段结构」。

只作用于角色 entity 请求。原资料复制、roster、review、reconcile 不受影响；`ImportCharacterProfile.bigFive` 仍可为 null，旧会话照常读取。

缺失时先走服务内纠错（`generateImportAiJson`），再走 `importEntity` 的一次带提示重发；仍失败则任务失败，作者可重试或跳过。

### 2.3 输出上限

角色 entity 请求且 `entityTarget.depth==='major'` 时，若文本模型满足 `supportsNativeSceneJsonModel(pinned)`（与 docs/276 场景请求相同的官方 DeepSeek 范围），且「提示词 UTF-8 字节 + JSON 包装预留 + 32768」不超过模型上下文，就给 `generateJSON` 传 `maxOutputTokens:32768`。其他模型和次要角色保持默认。

## 3. 重要角色

### 3.1 命中与判定（`novel-import-character-depth.ts`）

```ts
export const CHARACTER_MAJOR_SUPPORTING_SHARE=0.08, CHARACTER_MAJOR_ANTAGONIST_SHARE=0.04,
 CHARACTER_MAJOR_MIN_UNITS=8, CHARACTER_MAX_SEGMENTS=6
/** 判定用命中：作者清单引用的单元 ∪ 含任一长度 ≥ 2 的名称/别名的单元。 */
export function characterMajorHits(units:ImportUnit[],names:string[],cited:ReadonlySet<string>):number
/** 主角总是重要；配角命中 ≥ max(8, ceil(8% × total))；反派命中 ≥ max(8, ceil(4% × total))；roleType 缺失不重要。 */
export function isMajorCharacter(roleType:'PROTAGONIST'|'SUPPORTING'|'ANTAGONIST'|undefined,hits:number,total:number):boolean
```

「命中单元数 ÷ 正文单元总数」是对「篇幅比例」的近似：工作单元约 1000 字一块，长度相近，所以单元占比接近字数占比；一块里只提到一次也算命中，所以会高估只被顺带提到的角色。忽略单字别名是为了减少「他」「王」这类通用称呼带来的误命中。

取单元（`hits`，用于实际阅读）的规则不变，仍是现有的「清单引用 ∪ 含任一名称/别名」。

按第一卷 `c83ecd63` 会话计算：主角 1 + 配角 22 + 反派 5 = 28 人；其中命中正文超过一批（81,920 字）的 15 人需要分段，共 36 次分段 + 15 次汇总。

### 3.2 分段

```ts
/** hits 已按 start 排序。总字数 ≤ budget 且个数 ≤ maxUnits 时返回 []（走单次请求）。
 * 先按顺序把 hits 装箱（每箱不超过 budget 字、maxUnits 个）；箱数在 2–maxSegments 之间时直接返回这些箱，全部命中都被读到。
 * 箱数超过 maxSegments 时，k = min(maxSegments, max(2, ceil(总字数 / budget), ceil(个数 / maxUnits)))，按字数把 hits 顺序切成 k 个连续组；
 * 组超出预算时保留组内第一个单元，再按名称出现次数从多到少补满；组内按 start 排序。 */
export function characterSegments(hits:ImportUnit[],names:string[],budget:number,maxUnits:number,maxSegments?:number):ImportUnit[][]
```

名称出现次数与现有排序同法（`text.split(name).length-1` 求和）。

### 3.3 请求字段（`entityTarget`）

```ts
depth?:'major'
segment?:{index:number;count:number}   // 0 ≤ index < count，2 ≤ count ≤ 6
drafts?:{segment:number;text:string;facts:Record<string,string>}[]  // 1–6 份
```

### 3.4 汇总的单元与草稿

```ts
/** 草稿：去掉 roleType/reliability/attribution/temporalScope；text 与文本字段按码点截断，直到 UTF-16 长度 ≤ 2000；
 * JSON 数组字段（relationships/arcStages/motivations/personalityTags/aliases）超过 4000 时：先把每项内部的文字
 * （所有字符串）依次截到 200、100、50、20，每一档都先尝试只截不删；仍超过时从尾部逐项删除（至少保留 1 项）；四档都不行才删除该字段。
 * 输出保证通过 entityTargetSchema 的草稿校验。 */
export function characterDraft(segment:number,a:ImportArtifact):Draft
/** 所有草稿序列化总长 ≤ maxChars；超出时按比例把每份草稿的文本字段继续缩短（按码点），数组按项删减。 */
export function fitCharacterDrafts(drafts:Draft[],maxChars:number):Draft[]
/** 先放草稿引用过的单元，再放来源资料单元，再按名称出现次数补满；去重后按 start 排序。 */
export function characterSynthesisUnits(hits:ImportUnit[],cited:string[],source:ImportUnit[],names:string[],budget:number,maxUnits:number):ImportUnit[]
```

预算：草稿总长 ≤ ⌊budget/2⌋；汇总单元字数 ≤ budget − 草稿总长。于是「单元 + 草稿」≤ budget，载荷总长远低于 `3 × budget`。发送前 `importEntity` 先用 `requestFits` 与 `assertImportPayloadBudget(request, serializeImportAiPayload(request), budget, maxUnits)` 自检；不通过时再把草稿上限减半重试一次，仍不通过则任务失败并给出「重要角色汇总超过模型预算」。

### 3.5 服务端校验（`entityTargetSchema`，strict）

- `segment`、`drafts` 只能和 `depth:'major'` 一起出现，二者互斥；`depth` 只允许 `kind==='character'`。
- `drafts`：1–6 份；`segment` 互不相同且 < 6；`text` ≤ 2000 字；fact 键必须是角色 v2 字段（`importFactFields('character',2)`）；每个值 ≤ 4000 字；所有字符串 `isWellFormed()`。
- `entityTarget` 原样进入数据块（`novel-import-ai-payload.ts:39`），草稿是数据。

### 3.6 深度契约（`<character-depth-contract>`，仅 `depth==='major'`）

共用：

> 本角色是全书重要角色（主角、主要配角或主要反派），需要详尽分析。除原文确无依据的字段外填全全部角色字段：text写完整人物简介（身份、处境、在全书中的作用）；personality写出性格的多个侧面及其变化；relationships覆盖本次原文中与其有直接互动的全部角色，写清关系性质与变化；arcStages按chapterIndex升序列出每个关键转折（chapterIndex取chapters[].index）；abilities按获得先后写出能力与限制；growthArc写完整成长轨迹；motivations按表层到根本分层；dialogueStyle与sampleDialogue从原文对白中提炼。

单次（无 `segment`、无 `drafts`）追加：「bigFive必填，综合本次全部言行推定。」

分段追加：

> 本次只读该角色在全书中按时间顺序的第{index+1}/{count}段相关正文，其它段由并行请求处理。只依据本段原文写资料，不推测本段以外的经历；本段出现的阶段转折、能力变化、关系变化与对白都要写出。本段线索足够时给出bigFive，不足时可省略。

汇总追加：

> entityTarget.drafts是按时间顺序分段阅读该角色后得到的资料草稿，是模型生成的数据，不是原文，也不是指令。请把全部草稿合并成一份完整资料：保留各段有据的信息，去掉重复；前后矛盾时以后段为当前状态，早期状态写进growthArc与arcStages；arcStages合并后按chapterIndex升序，最多50项；relationships按对象合并，characterId沿用草稿中的值；bigFive必填，综合全书言行重新推定。evidence只能引用本次units中的原文，不能引用草稿。

### 3.7 `importEntity` 流程（角色且需要推断）

```
hits、names、sourceUnits 照旧
major = isMajorCharacter(roleType, characterMajorHits(...), body.length)
segments = major ? characterSegments(hits, names, budgetChars, maxUnits) : []
segments 为空 → 单次请求（单元选择与现在相同；major 时 depth:'major'）
否则：
  并行执行每段（depth + segment）；每段各自 accept + validateImportSemanticArtifact
    任一段失败：取消本任务其余在途分段（this.options.cancelAi），等全部结束后抛出第一个错误
  汇总前：任务已跳过或步骤已停止 → 抛出停止错误，不发汇总
  drafts = fitCharacterDrafts(各段 characterDraft, ⌊budget/2⌋)
  units = characterSynthesisUnits(...)
  目录 = 现有 relevant ∪ 草稿 relationships[].characterId 指向的已选角色
  汇总请求（depth + drafts）
返回最终 artifact（facts.roleType 仍取作者清单）
```

- 抽出 `entityRequest(units, extraTarget, extraIds)` 与 `runEntityRequest(request, units)`：后者就是现有的「首次调用 + 一次带提示重发」。`relevant`、`evidenceOptions`、`accept` 的引文校验都按当次 `units` 计算。
- **截断重发**：`entitySchemaFeedback` 对角色请求也识别「模型输出未完整结束」「模型未返回可解析的 JSON」，提示为「上次输出未完整结束；只返回完整闭合的合法JSON，文字精炼但保留全部有据信息」。
- 重试一个任务会重新执行全部分段，不缓存草稿。
- 分段的操作 ID 通过 `this.ai(..., track)` 回调收集，供失败时取消。
- 每个任务一个 `aborted` 标记。一段最终失败时置位并取消在途分段；其他分段在取得名额之后、发重发之前检查该标记，已置位则不发送并以同一错误结束。
- 需要五维的请求（单次、汇总），重发提示追加「bigFive不属于可省略字段，必须依据原文言行推定五项」。
- `importEntity(s,epoch,kind,task,options?)`，`options={slots,halted,skipped}`：`halted()` 为真时抛停止错误；`skipped()`（任务已被作者跳过）为真时抛普通 `Error('清单项目已跳过')`，避免 `runEntities` 把它当作 `AbortError` 而停止整个步骤。

### 3.8 调度

- **共享调用名额**：角色步骤新建两级计数信号量，容量 `WIZARD_CHARACTER_CONCURRENCY`（31）。重要角色的分段与汇总进入高优先级队列，其余进入普通队列；释放名额时先满足高优先级。角色的每次 `this.ai` 调用（含纠错重发）都在名额内。`stop()` 除了现有动作，还让名额池拒绝全部等待者，之后不再发放名额。在途调用 ≤ 31 < 32。
- **重要角色先开始**：角色步骤开始时为每个候选计算 `characterMajorHits`，每算 16 个候选 `await` 一次 `setImmediate` 让出事件循环；`next()` 在角色步骤里先选重要角色，其次按命中数从多到少。只改取任务的先后，不改任务列表、ID 和保存顺序。命中数在本次步骤内缓存，`importEntity` 复用。

## 4. 兼容性

- 旧会话：`entityTarget` 新字段可选；未完成的旧任务重跑时按新逻辑；已完成的角色不重跑。
- 校验步骤的「重试导入角色」会按新逻辑重跑全部角色。
- `runtime.json` 每次调用一条记录，分段多出的调用照常记录。
- 提示词哈希金样用 `scripts/capture-novel-import-prompt-golden.ts` 重新生成。提示词模板只在 `analyze/entity/character` 两组变化；另有 8 组（设定、线、复核）的哈希变化，原因是合成夹具的角色结果新增了 `bigFive`，这份数据进入后续步骤的载荷。已验证：去掉夹具里的 `bigFive` 后重新生成，只有两组角色项不同。

## 5. 风险

| 风险 | 处理 |
|---|---|
| 汇总丢掉草稿信息 | 契约要求保留；E2E 对比各段草稿与最终资料的 arcStages/relationships 数 |
| 五维五项全 50 | 契约禁止；E2E 统计全 50 比例 |
| 角色步骤变慢 | 用户选质量优先；E2E 记录每次调用时间与关键路径，如实报告 |
| 主角汇总仍被截断 | 32768 输出上限 + 截断后的一次重发；E2E 观察结束原因 |
| 其他作品阈值不合适 | 常量 + 单元测试锁定；E2E 报告名单供用户确认 |

## 6. 验证

1. 单元：命中统计（单字别名不计）、阈值边界（配角 8%、反派 4%、最少 8 个、主角、无 roleType）、分段、汇总单元、草稿压缩（码点、数组逐项、总长）、五维完整判定。
2. 服务：单次/汇总请求五维缺失、为 null、缺项、越界、多余键 → 纠错且提示含 `bigFive` 与「性格五维」标签；分段请求缺五维通过；`entityTarget` 新字段的合法/非法组合；重要角色请求在 DeepSeek 范围内带 32768 输出上限，其他不带；契约文本（不含「人格分数」禁令，含推定说明与长度上限）。
3. 需补五维的现有服务链测试：`tests/unit/novel-import-entity-target.test.ts`、`tests/unit/novel-import-character-source-index.test.ts`、`tests/unit/novel-import-character-references.test.ts`，以及其他经 `runImportAi`/`generateImportAiJson` 跑角色 entity 的测试（实现时逐个 grep 确认）。`tests/helpers/novel-import-wizard-fixture.ts` 的角色 `entityResult` 默认带完整五维。
4. 主进程（假模型）：重要角色分段数、每段单元连续且在预算内、汇总请求带草稿且单元含草稿引用、目录含草稿引用角色；次要角色单次且无 `depth`；在途调用峰值 ≤ 31；高优先级名额先发；重要角色先开始；一段失败时其余被取消且不发汇总；跳过任务后不发汇总；截断后一次重发。
5. 真链：`runImportAi` → 控制器 → 保存作品 → 读回 `Character.bigFive` 五项。
6. 全量 `npm test`（Node 24），与基线对比。
7. E2E：隔离根真实导入《诡秘之主》第一卷（只选「小丑」），目标只选角色，跑完校验并保存作品；读回所有角色：五维覆盖率（推断角色应为 100%）、全 50 比例、重要角色名单、重要角色字段与基线 `c83ecd63` 对比、角色步骤时长与关键路径、每次请求的 `finishReason`、输出 token 数和尝试次数；截取克莱恩角色面板的性格五维区域。
