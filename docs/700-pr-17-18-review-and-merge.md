# PR #17 / #18 检测、评审与合并记录

- 日期：2026-12-24
- 范围：检测 `mySingleLive/shakeink-desktop` 的 PR #17、#18 是否需要合并、是否达到可合并标准；通过则合并并做合并后验证。
- 判定基线：`origin/master` = `2496251`（本地 master 与之同提交）。

## 一、调研

### 1.1 两个 PR 的事实

| 项 | PR #17 | PR #18 |
| --- | --- | --- |
| 标题 | fix(ai): 修正被字符串化的数组容器闭合符类型错乱并恢复规划提案（#15） | Normalize Linux bootstrap platform and add shortcut namespace |
| 作者 / 来源 | dafeng-001（fork `dafeng-001/shakeink-desktop`，分支 `fix/tool-input-container-closer-repair`） | Hepengzhou（fork `Hepengzhou/shakeink-desktop`，分支 `master`） |
| head 提交 | `e0e2558` | `8136b4c` |
| 状态 | open，mergeable=clean | open，mergeable=clean |
| 提交数 / 改动 | 1 个提交，9 个文件，+1548 / −3 | 3 个提交，**0 个文件，+0 / −0** |
| 分叉点 | `3162a4f`（落后当前 master 122 个提交） | `3162a4f`（同上） |

取证方式：`gh` 的 keyring token 已失效（HTTP 401），改用 SSH 拉取 `refs/pull/17|18/head` 与匿名 REST API（仓库为公开仓库）读取标题、正文、评审与评论记录。

### 1.2 PR #18：不需要合并（问题已解决）

- 分支自身的提交 `bfcbe04`「fix(linux): normalize bootstrap platform and add linux shortcut namespace」与 master 上的 `8bd404f` **补丁逐字节相同**（`git show <sha> --format=''` 两份 diff 比对无差异）。
- 分支 head 的树与分叉点 `3162a4f` 的树完全一致（`git diff 3162a4f refs/remotes/origin/pr-18-head` 为空），GitHub 也报告 0 个改动文件。
- master 上已存在对应测试 `tests/unit/platform-normalization.test.ts`、`tests/unit/settings-linux-namespace.test.ts`，本机实测 **12/12 通过**。

结论：#18 想解决的问题本项目已解决，合并它不会带来任何改动，**不合并**。

### 1.3 PR #17：需要合并（问题未解决）

- 关联 issue #15 仍为 open：供应商把 `proposeNovelPlanning` 的 `operations` 序列化成字符串，且内层 JSON 闭合符类型写错，`repairToolInput` 无法还原 → 工具入参校验持续失败 → 整轮中断。
- 当前 master 的 `src/lib/ai/tool-input-repair.ts` 中 `parseEncodedContainer` 在内层 `JSON.parse` 失败时直接 `catch { return undefined }`，**没有任何闭合符修复**；`git grep repairContainerClosers origin/master` 为空；master 提交历史中也没有 #15 / 闭合符 / closer 相关修复。
- 分叉点之后 master 只改了同一文件的 `normalizeToolInput`（新增「字符串按分隔符拆成数组」与「枚举非法项丢弃」），`parseEncodedContainer` 与 `matchingContainerSchema` 未变，PR 的补丁区域可干净落到当前 master。

结论：#17 解决的问题本项目尚未解决，**需要合并**；是否可合并取决于下文测试与评审。

### 1.4 PR #17 自带的过程材料

- `docs/235` 技术方案（三轮独立审核：`docs/237` 初审、`docs/238` 复审、`docs/243` 终审，终审结论「方案成立，可在修正两处措辞后进入用例阶段」）。
- `docs/236` 测试用例 + `docs/239` 独立用例审核；`docs/240` 独立 code review（正文称 R1~R4 已修复并复核）。
- **缺口**：方案「关联文档」里计划的 `docs/241`（验证）与 `docs/242`（总结）未创建；PR 正文与评论均写明「真实数据根桌面版端到端验证（SYS-01/SYS-02）待执行」，未以模拟接口冒充。
- 已知残余（方案与终审均显式声明）：「已写错闭合符类型 + 后续截断」的复合形态会被放行，解析出的 operation 数可能少于模型本意；其安全网为**提示词级**（`applyPlanningProposal` 不校验作者确认），不是代码级强制。

### 1.5 合并相关约束

- 工作区在本次任务开始前即存在他人未提交改动（36 个已修改文件 + 7 个未跟踪路径，含 `package.json`、`tsconfig.foundation.json`、`docs/requirements-traceability.json` 等）。这些改动与 #17 的 9 个文件**无交集**，本次全程不触碰、不提交。
- 仓库内**没有**任何测试或脚本校验 `docs/` 编号唯一性（已 grep 确认）；#17 新增的 `docs/235…243` 与 master 上同编号不同主题的文档（`docs/235-import-abandon-plan.md` 等 9 个）文件名不同，合并不会冲突。

## 二、检测与测试

### 2.1 RED 取证：问题在 master 上确实未解决

把 PR 的新测试文件原样放到**未修复的 master** 上运行（`node --import tsx --test tests/unit/tool-input-container-closer-repair.test.ts`）：

- 35 例中 **20 通过 / 15 失败**，失败的全是「必须修复」的正例：CL-01~CL-08、CL-35、CL-25、CL-26、CL-27、CL-28、CL-32、CL-30b。
- 通过的 20 例全是「必须不修复」的反例（master 从不修复，故天然通过），说明这些反例不构成对 PR 的伪证。

### 2.2 基线回归

- 既有 `tests/unit/tool-input-repair.test.ts`：master 上 **9/9 通过**。
- PR #18 相关 Linux 用例（`platform-normalization` + `settings-linux-namespace`）：master 上 **12/12 通过**。

### 2.3 全量回归基线（未合并状态）

`node --import tsx --test tests/unit/*.test.ts tests/integration/*.test.ts`（即 `npm run test`）在合并前跑一遍作为对照基线，日志 `test-results/pr17-baseline-full.log`。基线本身即存在大量预存失败（macOS 签名、路径分隔符、Electron 预检、启动恢复时延等），与 PR 作者正文描述一致；合并后需按用例名做差集比对。

## 三、独立 Code Review（子代理，只读）

评审范围：实现与 `docs/235` 放行条件的一致性、与当前 master 的交互、内容安全性、测试有效性、残余风险安全网事实、合并卫生。评审方未运行任何测试（与主代理的全量回归避免争抢），结论基于静态取证。

**总结论：可合并但需附条件；无代码级阻塞缺陷。**

### 3.1 实现一致性（通过）

- 4 条放行条件逐条一致：条件 1（`inString` → 返回 null，且在补齐之前判定）、条件 2（`rewritten >= 1 && padded <= 1`）、条件 3（修正串再次 `JSON.parse`）、条件 4（`accept()` 类型一致）；转义口径（通用 `escaped` 标志）、单次线性扫描、LIFO 补齐均与方案一致。
- 修复只在 `catch` 分支触发；内层 JSON 合法但类型不符时仍 `return undefined`，无误放行。
- 合并预检 `git merge-tree 3162a4f origin/master pr-17-head` 冲突标记为 0：master 侧改动只在 `normalizeToolInput`（`tool-input-repair.ts:173-200`），与 PR 侧 `parseEncodedContainer` 的 hunk 不重叠。

### 3.2 残余风险安全网的事实核对（当前 master）

| 事实 | 结论 | 证据 |
| --- | --- | --- |
| `proposePlanning` 只写 `contentVersion`（`PlanningProposal`）、不写 `planningDocument` | 属实 | `src/lib/services/planning.ts:578-632`，唯一写入在 `:611-619`；`planningDocument.upsert` 只出现在 `:326` 的 mutate 路径 |
| `applyPlanningProposal` / `applyNovelPlanningProposal` 无代码级作者确认校验 | 属实 | `planning.ts:653-668` 只校验提案存在与 chronology 改写；`src/lib/ai/planning-tools.ts:79-87` 的 execute 直接 `run(() => applyPlanningProposal(scope, proposalId))`，确认只存在于描述文本 `planning-tools.ts:81` 与 `planning.ts:629` 的回执 message |
| master 新增的 docs/624 P13 `PLANNING_CHRONOLOGY` 拦截能否覆盖「operation 缺失」 | **不能** | `src/lib/planning/chronology.ts:135-162` 只校验世界事件时间先后；`planning.ts:661` 仅以 `{ chronology: true }` 启用；提案 schema 只要求 `operations` min(1)/max(200)，不校验模型本意 |

即：PR 自述的「提示词级安全网」在当前 master 上仍然成立，且没有新增代码级兜底。

### 3.3 非阻塞发现（合并后跟进）

1. **与 master 枚举过滤组合后的新暴露面（中）**：修复失败时落到 master 的「字符串按分隔符拆分」分支，行为与 master 完全一致（无回归）；但修复成功后进入 master 的枚举数组过滤（`tool-input-repair.ts:183-188`），真实受影响 schema 存在（`src/lib/ai/tools.ts:81` 的 `confirmPending: z.array(z.enum([...]))`、`src/lib/services/theme.ts:18`）。合并前 `["channel","genra"}` 会拆出垃圾串并被 zod 显式拒绝；合并后会被修成合法数组、非法枚举项被静默丢弃后通过。因此 `docs/235:168`「不删除任何数组元素」的表述在合并后不再严格成立，需要显式声明。
2. **CL-30a 断言空洞**：`tests/unit/tool-input-container-closer-repair.test.ts:318-337` 未断言夹具被放行；拒绝时 `typeof repaired === "string"` 导致原串自比、恒真。主代理 RED 数据佐证：CL-30a 在未修复 master 上**通过**，对「什么都不修」零判别力。建议补 `assert.notEqual(typeof repaired, "string")`。
3. **CL-30c 未按文档实现**：`docs/236:95` 要求对错误实现逐一跑测试集断言被抓住，实际实现只复述 CL-18 夹具、未做真实注入；判别力实际由 CL-32 / CL-33 / CL-18 承担。
4. **CL-30b 与文档偏差**：`docs/236:94` 称注入「替换/删除/插入/截断」，实现只有 3 类、**无截断变异**；`docs/235:130` 的「放行 190 例、op 缺失 13 例」无法由已提交测试复现，不应作为已验证结论引用。
5. **LIFO 无用例守护**：`padded <= 1` 下 FIFO 与 LIFO 不可观测，实现正确但无函数级断言。
6. **文档编号撞号**：PR 的 235/236/237/238/239/240/243 与 master 全部撞号（master 自身已有 238/239/242/243 各两份），且无编号唯一性校验 → 不阻塞，建议后续改到 700+。
7. **编号缺口 CL-09 / CL-34** 在 `docs/236` 用例表中同样未定义 → 非遗漏。
8. `docs/235:243`「数值截断…（`rewritten === 0` 时被拦）」表述不完整：伴随类型错位时不拦（CL-25 注释已承认）。

### 3.4 测试有效性

35 例具备判别力：15 例正例在未修复实现上全红（见 2.1），`CL-30b` 的 `passed > 0` 下限断言（测试文件 `:372`）是杀死「删掉新逻辑」的关键，M1/M2/M3 各有独立杀伤夹具（CL-32 / CL-33 / CL-18）。第 2、3、4 条削弱「内容未变」与「只丢整块」两项主张的证据强度，但不改变可合并结论。

## 四、合并标准判定

| 判据 | 结论 | 依据 |
| --- | --- | --- |
| 问题在本项目尚未解决 | 是 | 2.1 RED：未修复 master 上新用例 15/35 失败；master 无 `repairContainerClosers`、无 #15 相关提交 |
| 测试通过 | 是 | 合并态定向 57/57；typecheck 合并前后均 exit 0；全量差集见第六节 |
| 无阻塞缺陷 | 是 | 独立评审「必须修」项为空；实现与方案 4 条放行条件一致；`git merge-tree` 预检 0 冲突 |
| 过程材料齐备 | 部分 | 方案三轮独立审核、用例独立审核、独立 code review 均在 PR 内；但 `docs/241`（验证）与 `docs/242`（总结）未创建，真实数据根端到端（SYS-01/SYS-02）未执行 |

**判定：PR #17 合并。** 缺口属流程门禁而非代码缺陷：全量用例由本次验证承担（第六节），而「真实目标系统验证」需要真实模型与真实数据根，本环境无法执行，按仓库纪律不以模拟接口冒充——因此如实记为未执行，不作为已通过项。

**PR #18 不合并**（第一节），本 PR 到此结束。

## 五、合并与合并后验证

### 5.1 合并方式

`gh` 的 keyring token 失效（HTTP 401），无法用 `gh pr merge`；改用本地 `git merge --no-ff` 后推送，GitHub 会因 head 提交成为 master 祖先而把 PR 标记为已合并。

- 合并提交：`2a1fe3f`，父节点 `2496251`（master）+ `e0e2558`（PR head）；提交信息含 `Closes #15`。
- 合并暂存内容核对：正好 9 个文件、+1548 / −3，与 PR 一致；`src/lib/ai/tool-input-repair.ts` 自动合并无冲突。
- 工作区中他人的 36 个未提交修改与 7 个未跟踪路径全程未被暂存、未被提交。

### 5.2 合并态验证

| 项 | 结果 |
| --- | --- |
| `npm run typecheck` | 合并前 exit 0、合并后 exit 0 |
| 定向测试（`tool-input-container-closer-repair` 35 + `tool-input-repair` 9 + `ai-markdown-rich-prompts` + `character-writing`） | **57 / 57 通过**，0 失败 |
| `CL-30b` 差分测试耗时 | 未修复 master 上 268.5 s → 合并后 34 ms（修复路径直接命中，不再落到分隔符拆分分支） |

### 5.3 枚举数组组合行为（实测，非静态推演）

用生产 schema（`src/lib/ai/tools.ts:81` 的 `confirmPending`，其 jsonSchema 为 `items: { type: "string", enum: [...] }`）对比合并前后 `normalizeToolInput`：

| 输入（被字符串化的 `confirmPending`） | 合并前 | 合并后 |
| --- | --- | --- |
| `["channel","genra"}` | `["[\"channel\"","\"genra\"}"]` → zod **拒绝** | `["channel"]` → zod **通过** |
| `["channel","genre"}` | 垃圾串 → zod 拒绝 | `["channel","genre"]` → 通过 |
| `["channel","length","tags"}` | 垃圾串 → zod 拒绝 | `["channel","length","tags"]` → 通过 |
| `["channel","genra"]`（合法 JSON） | `["channel"]` → 通过 | `["channel"]` → 通过 |

结论：合并后「闭合符错乱」的输入会被修成合法数组，再进入 master 已有的枚举过滤，非法枚举项被静默丢弃。**这不是新策略**——合法 JSON 的同类输入在合并前后行为一致（都是丢弃非法项）；变化在于原本会被 zod 显式拒绝的输入现在会通过。对 `confirmPending` 的语义影响是「该字段不被确认/锁定、保持 pending」，不涉及内容改写。该行为需在 `docs/235` 中显式声明（见七.3）。

### 5.4 合并后全量回归

见第六节（差集比对）。

## 六、全量回归差集比对（合并前 vs 合并后）

同一命令 `node --import tsx --test tests/unit/*.test.ts tests/integration/*.test.ts`（即 `npm run test`）、同一工作区（他人未提交改动保持不变）：

| 项 | 合并前基线 | 合并后 |
| --- | --- | --- |
| tests | 6927 | 6962（+35，正好是新增用例文件） |
| pass | 6344 | 6386（+42 = 新增 35 + 原有 7 项转绿） |
| fail | 566 | 564 |
| cancelled | 17 | 12 |
| duration | 807 s | 739 s |

按用例名做集合差（两边均去重排序后 `comm -13` / `comm -23`）：

- **新增失败：0 项**——合并后失败的每个用例名，在基线中都已经是失败项。
- 消失失败：7 项（`LP-30`、`RFI-07/14`、`RFI-08/09`、`RFI-10/10b/11`、`RFI-12`、`RFI-13`、`v4 07`），均为基线中的时延/资源类预存失败，合并后转绿。
- 新增的 35 个 CL 用例在全量运行中全部通过。

**结论：合并未引入任何新的失败用例。** 基线的 566 项失败为预存问题（macOS 签名、路径分隔符、Electron 预检、启动恢复时延，以及工作区中他人未提交改动的影响），与本次合并无关。

比对口径说明：差集按「用例名去重后的集合」计算，因此**同名用例跨文件**的差异无法由该口径识别；`cancelled` 数量在两次运行间有波动（17 → 12），属并发时延抖动。为此另外核对：新增用例文件 35 例全通过、`tests/unit/tool-input-repair.test.ts` 等引用方在定向运行中 57/57 通过、合并前后 typecheck 均通过。

## 七、已知问题与跟进项（合并后待办）

1. **真实数据根端到端未执行**（SYS-01/SYS-02）：需在有真实模型与真实数据根的环境补做；本环境无模型、无凭据，未以模拟接口冒充。
2. **流程文档缺口**：PR 方案计划的 `docs/241`（验证）与 `docs/242`（总结）未创建。本文件记录了本次验证与评审结论，可作为验证记录，但 PR 自身的 241/242 仍缺失。
3. **`docs/235` 需补声明**：与 master 枚举过滤组合后，「不删除任何数组元素」不再严格成立（5.3 实测）。
4. **CL-30a 断言空洞**：拒绝路径上原串自比恒真，对「什么都不修」零判别力（RED 数据佐证其在未修复 master 上通过）；建议补 `assert.notEqual(typeof repaired, "string")`。
5. **CL-30c / CL-30b 与文档偏差**：CL-30c 未做真实缺陷注入；CL-30b 无截断变异，`docs/235:130` 的「放行 190 例、op 缺失 13 例」无法由已提交测试复现，不应作为已验证结论引用。
6. **文档编号撞号**：PR 的 235–243 与 master 同编号不同主题文档撞号（master 自身亦有多组重号），建议后续统一改到 700+ 并建立编号唯一性校验。
7. **残余风险**：复合形态（已写错类型 + 后续截断）会放行且 op 数可能少于模型本意，安全网为提示词级（3.2 已核实，master 的 `PLANNING_CHRONOLOGY` 拦截不覆盖）；建议后续评估给 apply 路径加代码级确认，或对「op 数少于本意」给出提示。
8. **issue #15 的其余三项不在本 PR 范围**：失败计数去重键、`AI_InvalidResponseDataError` 独立分类、无写入时的文案准确性（PR 方案显式声明另开分支）。

## 八、证据清单

- **引用与提交**：`refs/remotes/origin/pr-17-head`（`e0e2558`）、`refs/remotes/origin/pr-18-head`（`8136b4c`）、分叉点 `3162a4f`、合并前 master `2496251`、合并提交 `2a1fe3f`。
- **关键命令**：`git ls-remote origin 'refs/pull/17/*' 'refs/pull/18/*'`；`git diff 3162a4f refs/remotes/origin/pr-17-head`；`git diff 3162a4f refs/remotes/origin/pr-18-head`（空）；`git show bfcbe04 --format=''` 与 `git show 8bd404f --format=''` 逐字节比对；`git merge-tree 3162a4f origin/master refs/remotes/origin/pr-17-head`；`node --import tsx --test …`；`npm run typecheck`。
- **PR 元信息**：匿名 REST API `https://api.github.com/repos/mySingleLive/shakeink-desktop/pulls/17`、`/pulls/18`、`/issues/15`（`gh` token 失效，故未用 `gh`）。
- **本地日志**（`test-results/`，已被 `.gitignore` 忽略，不入库）：`pr17-baseline-full.log`、`pr17-baseline-failures.txt`、`pr17-baseline-typecheck.log`、`pr17-merged-targeted.log`、`pr17-merged-typecheck.log`、`pr17-merged-full.log`。
- **随合并入库的 PR 文档**：`docs/235`–`docs/240`、`docs/243`。

