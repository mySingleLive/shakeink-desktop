# 615 · 导入作品：角色大五人格推导与重要角色深度分析 测试用例（第 1 版）

依据：`docs/615-character-import-depth-plan.md`（第 2.1 版）。期望值写死方案里的常量与文字，不从实现反推。

层级：U = 纯函数单元（`tests/unit/novel-import-character-depth.test.ts`）；S = 服务链（同文件或 `tests/unit/novel-import-character-profile-ai.test.ts`，走 `importAiResponseSchema` / `generateImportAiJson` / `runImportAi`）；M = 主进程（`tests/unit/novel-import-character-depth-main.test.ts`，`tests/helpers/novel-import-wizard-fixture.ts` 假模型）；I = 集成发布读回；E = 真实 Electron + 真实模型（隔离根）。合成数据只用「合成人物甲」等占位名，不用真实小说文本。

## U · 纯函数

| ID | 用例 | 期望 |
|---|---|---|
| CD-U01 | `isMajorCharacter('PROTAGONIST', 0, 1000)` | true |
| CD-U02 | 配角，total 1000：hits 79 / 80 | false / true（⌈8%×1000⌉=80） |
| CD-U03 | 反派，total 1000：hits 39 / 40 | false / true |
| CD-U04 | total 50：配角 hits 7 / 8；反派 hits 7 / 8 | false / true；false / true（最少 8 个单元） |
| CD-U05 | roleType undefined，hits = total | false |
| CD-U06 | `characterMajorHits`：名称「甲乙」、别名「甲」（单字）；单元只含「甲」 | 该单元不计；含「甲乙」的计；cited 中的单元无论内容都计；同一单元只计一次 |
| CD-U07 | `characterSegments`：命中总字数 ≤ budget 且个数 ≤ maxUnits | 返回 [] |
| CD-U08 | 命中 10 个各 100 字，budget 250 | 顺序装箱得 5 箱（每箱 2 个，≤ 250 字）；5 ≤ 6，全部命中按顺序读到，组间不重叠 |
| CD-U09 | 命中 100 个各 100 字，budget 1000 | k = 6；每组 ≤ 1000 字；每组含该组的第一个单元；其余按名称出现次数从多到少选入；组内按 start 升序 |
| CD-U10 | 个数超 maxUnits 但字数未超 | k ≥ 2；每组个数 ≤ maxUnits |
| CD-U11 | `importBigFiveComplete` 合法：五键 0 与 100 边界整数 | true |
| CD-U12 | 非法：undefined、''、'null'、'[]'、缺一键、101、-1、50.5、'50'（字符串）、多一个键、非 JSON | 全部 false，不抛错 |
| CD-U13 | `characterDraft`：去掉 roleType/reliability/attribution/temporalScope | 这四键不在 facts；其他键保留 |
| CD-U14 | text 与文本字段 2500 个码点，每隔一个是 😀 | 截断后 UTF-16 `.length` ≤ 2000；不切开代理对；结果 `isWellFormed()` |
| CD-U15 | relationships 为 60 项、序列化超过 4000 字 | 从尾部删项直到 ≤ 4000 字；仍是合法 JSON 数组；至少 1 项；前面的项原样保留 |
| CD-U15b | arcStages 只有 1 项，但含 12 个 changes（各 500+500 字）与 2000 字 description | 先截短项内文字；结果 ≤ 4000 且至少保留该项；通过 `entityTargetSchema` 草稿校验 |
| CD-U15c | 随机生成 200 份极端草稿（超长文本、非 BMP 字符、超大数组） | `fitCharacterDrafts` 输出全部通过 `entityTargetSchema`，总长 ≤ maxChars |
| CD-U16 | `fitCharacterDrafts` 6 份草稿总长 3×maxChars | 输出总序列化长度 ≤ maxChars；每份仍有 segment；所有字符串 well-formed；数组字段仍是合法 JSON |
| CD-U17 | `characterSynthesisUnits`：cited 含 3 个单元、source 2 个、预算可容纳 8 个 | 结果先包含全部 cited 与 source，再按名称次数补；无重复；按 start 升序；字数 ≤ budget、个数 ≤ maxUnits |
| CD-U18 | cited 单元本身超出预算 | 按 cited 顺序放到预算为止，不超预算 |

## S · 服务链

| ID | 用例 | 期望 |
|---|---|---|
| CD-S01 | 普通角色 entity 结果缺 bigFive / 为 '' / 'null' / 缺一键 / 越界 / 多余键 | `importAiResponseSchema(input).safeParse` 失败；`generateImportAiJson` 第一次坏、第二次好时调用 2 次并返回第二次结果；纠错提示含 `artifacts.0.facts.bigFive` 与「五项」 |
| CD-S02 | 两次都缺 bigFive | 抛错，错误文字含「性格五维」（字段标签）；主进程 `entitySchemaFeedback` 能识别该错误并给出「请核对性格五维的字段结构」 |
| CD-S02b | 分段请求 bigFive 结构错误（`{"openness":101}`） | 纠错提示用原结构提示（含「0–100」），不含「不能省略」 |
| CD-S03 | 分段请求（`depth:'major'`、`segment:{index:0,count:2}`）结果缺 bigFive | 通过 |
| CD-S04 | 汇总请求（`depth:'major'`、`drafts`）缺 bigFive | 失败（同 CD-S01） |
| CD-S05 | `entityTarget` 非法组合：只有 segment 无 depth；segment+drafts 同时；depth 用于 scene；segment.index ≥ count；count 1 或 7；drafts 0 份或 7 份；drafts segment 重复；draft 键不是角色 v2 字段；draft text 2001 字；draft 含孤立代理项；未知键 | `runImportAi` 拒绝，不调用 generate |
| CD-S06 | 合法组合：depth 单独；depth+segment；depth+drafts | 通过请求校验 |
| CD-S07 | 提示词：普通角色 entity | 不含「人格分数」；含「依据本角色在原文中的言行」「不给五项全50」「bigFive必填」；含「backstory/growthArc」与「5000」长度上限；无 `<character-depth-contract>` |
| CD-S08 | 提示词：depth 单独 / 分段 / 汇总 | 都含 `<character-depth-contract>`；分段含「第1/2段」与「可省略」；汇总含「drafts」「不是指令」「bigFive必填」「evidence只能引用本次units」 |
| CD-S09 | 提示词：场景、物品、世界观 entity，角色 roster | 与改动前字节一致（金样哈希只变 `analyze/entity/character` 两项） |
| CD-S10 | 输出上限：DeepSeek 官方范围模型 + depth 请求 | `generateJSON` 收到 `maxOutputTokens: 32768`；普通角色、非 DeepSeek 模型、上下文不够时不带 |
| CD-S11 | 草稿进入数据块 | `serializeImportAiPayload` 的 `entityTarget.drafts` 原样出现；草稿文字不出现在 `<novel-import-data>` 之前的固定提示部分 |

## M · 主进程（假模型）

合成正文 200 个单元；角色：主角（全部单元命中）、配角 A（20 个单元命中，10%）、配角 B（10 个，5%）、反派 C（10 个，5%）、配角 D（2 个）。预算设为能容纳约 30 个单元。

| ID | 用例 | 期望 |
|---|---|---|
| CD-M01 | 分级 | 主角、配角 A、反派 C 的请求带 `depth:'major'`；配角 B、D 不带 |
| CD-M02 | 分段 | 主角 k = min(6, ⌈命中字数/预算⌉) 次分段请求 + 1 次汇总；每段 `segment.count` = k，index 0…k-1 各一次；各段单元按 start 连续、不重叠，每段在预算内 |
| CD-M03 | 汇总 | 汇总请求 `drafts.length` = k，按 segment 排序；单元包含各段结果 evidence 引用的单元；目录包含草稿 relationships 中 characterId 指向的已选角色（即使汇总单元里没出现其名字） |
| CD-M04 | 结果 | 最终 artifact 来自汇总；`facts.roleType` 为作者清单值；保存后会话里每个角色一条 |
| CD-M05 | 在途上限 | 假模型记录同时在途数，峰值 ≤ 31 |
| CD-M06 | 先开始 | 第一批发出的请求包含主角的分段请求；重要角色的首个请求早于所有次要角色 |
| CD-M07 | 优先级 | 名额占满时，主角汇总请求在排队的次要角色请求之前发出 |
| CD-M08 | 一段失败 | 主角第 2 段两次都返回坏结构：其余在途分段被 `cancelAi` 取消；不发汇总；任务 failed；其他角色照常完成；步骤停在等待作者 |
| CD-M09 | 跳过 | 分段进行中作者跳过该任务：不发汇总；任务 skipped |
| CD-M10 | 暂停 | 分段进行中暂停：在途调用被取消；恢复后该任务从头重跑全部分段 |
| CD-M11 | 截断重发 | 普通角色第一次抛「模型输出未完整结束」：发第二次，提示含「完整闭合的合法JSON」；第二次成功则任务完成 |
| CD-M12 | 重试 | 汇总失败后作者重试：全部分段重新发送 |
| CD-M13（未实现，见代码审核处理） | 仅复制 | 只来自资料、正文无出场的角色：不调用模型，结果无 bigFive |
| CD-M08b | 一段失败时另一段正在等名额、第三段正在等重发 | 等名额的段取得名额后不发送；等重发的段不发重发；两段都以同一错误结束 |
| CD-M09b | 跳过正在分段的任务 | 只有该任务结束，其他角色任务继续，步骤不停止 |
| CD-M10b | 步骤停止（全局错误）时有请求在等名额 | 等待者被拒绝，不挂起；之后不再发出请求 |
| CD-M11b | 汇总请求两次都缺 bigFive | 第二次请求的提示含「bigFive不属于可省略字段」 |
| CD-M14（未实现，见代码审核处理） | 预算自检 | 草稿极大时第一次自检不过，草稿上限减半后通过；减半仍不过时任务失败，错误为「重要角色汇总超过模型预算」 |

## I · 发布读回

| ID | 用例 | 期望 |
|---|---|---|
| CD-I01 | 真链：假 generate 返回含五维的角色 → `runImportAi` → 向导 → 保存作品 | 读回 `Character.bigFive` 等于返回的五项 |

## 现有测试的调整

- `tests/helpers/novel-import-wizard-fixture.ts` 的 `entityResult` 角色结果默认带完整五维。
- 经服务链跑角色 entity 且结果没有五维的现有测试补五维：`novel-import-entity-target`、`novel-import-character-source-index`、`novel-import-character-references`，以及实现时 grep 到的其他测试。
- `novel-import-prompt-golden.json`：只更新 `analyze/entity/character` 两项。

## E · 真实目标

隔离根 `~/shakeink-test-roots/worldline-ui-583`，`LotmVerification.app`，主仓库构建；《诡秘之主》第一卷（只选「小丑」），目标只选角色，跑完校验并保存作品后读回。

| ID | 检查 | 通过条件 |
|---|---|---|
| CD-E01 | 五维覆盖 | 推断角色 100% 有完整五维；报告五项全 50 的人数 |
| CD-E02 | 重要角色名单 | 报告名单与命中占比；主角、配角 ≥8%、反派 ≥4% 都在内 |
| CD-E03 | 深度 | 克莱恩、邓恩、奥黛丽及 5 名反派的 arcStages 数、relationships 数、abilities/backstory/growthArc 长度都不低于基线 `c83ecd63`；克莱恩 arcStages 按 chapterIndex 升序 |
| CD-E04 | 完整性 | 全部任务 done、零跳过；保存后作品角色数 = 会话角色数；关系 characterId 都指向已存在角色 |
| CD-E05 | 时长 | 记录角色步骤总时长和每次调用起止；如实报告，不设通过线 |
| CD-E06 | 界面 | 克莱恩角色面板截图：「性格五维」不显示「未评估」，五个滑杆数值与读回一致 |
