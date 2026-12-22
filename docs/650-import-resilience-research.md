# 650 · 导入作品：场景步骤卡死、导入失败重试与全流程可跳过 —— 调研

日期：2026-12-18。状态：调研完成；UI 设计稿 `design/import-resilience/index.html` 待用户审核；审核通过后再出技术方案、测试用例与实现。

依据：用户 2026-12-18 反馈与截图（第 12 / 22 步「导入场景」，顶部错误「导入实体引用类型或归属无效」，进度「已完成 163 / 403 · 240 项已跳过」，底栏只有「停止导入 / 返回修改选择 / 暂停」）；仓库源码；三个只读子代理的取证报告（卡死链路、失败与重试、跳过与继续），核心链路另由主代理逐行核对。下文所有结论都带 `文件:行号`。

## 0. 结论摘要

| 用户问题 | 根因（一句话） |
| --- | --- |
| 导入场景环节卡住 | 步骤收尾的引用解析会**抛错**，异常落到全局兜底后步骤永久停在 `running` + `phase='failed'`，而实体导入步骤的 UI 在该状态下**没有任何继续/重试入口**。 |
| 角色/场景/物品导入错误多、要手动重试好几次 | 实体任务只有「服务层 1 次 + 主进程 1 次」纠错，**没有调度层自动重试**；传输/超时类错误在实体阶段直接判死；物品连截断纠错分支都没有。 |
| 有错误也必须能跳过并走完流程 | 导入步内失败项可跳过，但**步骤级错误、行步骤（17–20）失败、校验页部分未通过项**三类没有出口。 |

## 1. 现象与复现条件

截图状态可由代码精确复现：第 12 步所有场景任务都进入 `done` / `skipped`（因此进度显示 163 完成 + 240 跳过），调度器在收尾时执行引用解析并抛错，异常冒泡到 `launch` 的兜底，会话被写成 `phase='failed'`、`error='导入实体引用类型或归属无效'`，而 `wizard.stepState['import-scene']` 仍是 `running`。

## 2. 问题一：第 12 步「导入场景」收尾卡死

### 2.1 调用链与落地状态

```
wizardRun → runEntities('scene') → 步骤收尾 checkpoint → resolveWizardReferences → importNativeMappings → prune → drop 抛错
```

- 收尾：`desktop/main/novel-import.ts:1096`——所有任务 `done|skipped` 后才调 `resolveWizardReferences(s,kind)`，再 `advance(s)`。
- 引用解析：`desktop/main/novel-import.ts:1103-1120`，末尾 `importNativeMappings(s.artifacts)`（`:1119`）。
- 抛错点：`desktop/core/novel-import-semantic-state.ts:57`
  ```ts
  const drop=(a,fields)=>{if(a.origin!=='source')throw Error('导入实体引用类型或归属无效');...}
  ```
  即：**非 source 产物（`inferred` / `confirmed`）一旦被判定引用无效，不是降级而是抛错**；同文案另见 `desktop/core/novel-import-semantics.ts:305`。
- 落地：`checkpoint` 先执行回调再保存，回调抛错导致 `advance` 未执行；异常沿 `runEntities` → `wizardRun` 冒泡到 `desktop/main/novel-import.ts:2301` 的兜底：`s.phase='failed'`、`s.error=...`，**`stepState` 保持 `running`**，且不会自动重试（任务已从 `jobs` 移除）。

### 2.2 触发条件：哪些引用会让收尾抛错

`importNativeMappings` 的 `prune`（`desktop/core/novel-import-semantic-state.ts:58-68`）对**每一条**可投影产物检查下列引用，任一无效即 `drop`：

| 引用字段 | 目标要求 | 收尾前是否被清理 |
| --- | --- | --- |
| `facts.characterId` / `sceneId` / `itemId`（知识字段，**所有种类都可带**） | 目标存在、种类正确且可投影 | **从不清理** |
| 角色 `relationships[].characterId` | 同上 | 仅 `schema===2` 且当前步为角色时清理（`:1113-1115`） |
| 场景 `native.parentId`（由 `facts.parentId` 派生，`novel-import-semantics.ts:246-267`） | 父存在且可投影 | 仅 `schema===2` 且当前步为场景/世界时清理（`:1117`） |
| 世界 `parentId` / `worldId` / MAP 父级 | 存在、种类与归属正确 | 同上，范围有限 |
| 世界线 `parentId` / `people`、叙事线 `narrator` / `refs` | 存在且种类正确 | 从不清理 |

两条关键事实：

1. **清理范围过窄**。`resolveWizardReferences` 只处理 `a.schema===2 && a.kind===kind` 的产物（`:1113`），而**从源资料复制的场景产物没有 `schema` 字段**（`desktop/main/novel-import.ts:302`、`desktop/main/novel-import-scene-identity.ts:77`），因此它们残留的 `facts.parentId` 不会被清理。
2. **模型可以自由写知识引用字段，而 `accept()` 不校验**。提示词明确允许场景/物品/角色产物输出 `characterId` / `sceneId` / `itemId`（`desktop/core/novel-import-semantics.ts:53-61`、`desktop/service/novel-import-ai.ts:406`），而 `importEntity` 的 `accept` 只校验 id/kind、世界归属、`parentId`、角色关系与证据（`desktop/main/novel-import.ts:1899-1908`），**不校验这三个知识字段**。

由此得到最典型的卡死链路（与截图的「240 项已跳过」吻合）：

> 父场景被跳过/未选中/归属待确认 → 从资料复制的子场景仍带 `parentId` → 父产物缺失或不可投影 → 复制场景被降级出 `projectable` → 引用它的 `inferred` 子场景在 `prune` 中判为无效 → `drop` 抛错 → 步骤卡死。

同理，模型写出的 `characterId` / `sceneId` / `itemId` 只要指向被跳过或根本不存在的实体，收尾必抛错。

### 2.3 为什么 UI 没有出口

- `ImportStep` 的「继续导入」只在 `stuck` 时出现：`stepState==='waiting' && phase==='select' && !failed`（`src/components/desktop/NovelImportWizard.tsx:174`）；卡死态是 `running` + `failed`，两个条件都不满足。
- `RunningFooter`（`:50-53`）此时渲染「暂停」，而暂停后继续只会重跑同一收尾、必然再次抛错。
- 「跳过失败项并继续（N）」只在有 `failed` 任务时出现（`:186`）；卡死态没有失败任务，主进程 `wizardTask` 还会因 `targets.length===0` 抛「导入任务无效」（`desktop/main/novel-import.ts:671`）。
- 其它动作全部被守卫挡住：`wizard-redetect`（`当前步骤不能编辑清单` / `当前步骤没有失败，无需重试`，`:650`）、`wizard-retry-kind`（`只能在校验步骤重试导入`，`:1817`）、`wizard-next`（导入步无分支，`当前步骤不能继续`，`:684-712`）、`wizard-back`（`:2128`）。
- 唯一非破坏性出路是「返回修改选择」回到 `detect-scene`，但那会**丢弃已导入的全部场景结果并重新识别**；「停止导入」直接删除这次导入。

### 2.4 同类卡死点（同一根因）

- 角色 / 物品 / 世界观步骤共用 `runEntities` 收尾路径，同样会卡死；角色另有前置检查「已完成角色资料缺失或身份不唯一，请重试角色导入」（`:1105-1111`），同样落到 `phase='failed'`。
- 校验页点「保存作品」时 `wizardNext` 再次执行 `importNativeMappings`（`:688`）；发布前 `assertPlan` 也再执行一次（`desktop/service/novel-import-publish.ts:83`）。坏数据即使绕过第 12 步，也会在保存前再次抛同一错。

## 3. 问题二：角色/场景/物品导入失败频繁，且没有自动重试

### 3.1 现有重试层级（实体任务）

| 层 | 位置 | 行为 |
| --- | --- | --- |
| 请求层网络重试 | `src/lib/ai/network-retry.ts` | 408/409/425/429/5xx 与读超时自动重试，耗尽后抛出 |
| 服务层结构化生成 | `src/lib/ai/generate.ts:252-280` | `maxGenerations=2`，即 1 次纠错 |
| 主进程字段纠错 | `desktop/main/novel-import.ts:1926-1938` | 首次失败后附固定 hint **再发 1 次**，第二次失败即抛 |
| 调度层 | `desktop/main/novel-import.ts:1080-1082` | **角色/场景/物品无重试**；仅世界条目有 `worldEntryRerunnable` 外层重跑 1 次 |

对照：识别/清单步骤有拆分 + 最多 3 次（`ROSTER_UNIT_ATTEMPTS`，`:226-228`），行步骤 17/18 有 5 次退避（docs/590，`:1230-1242`）。**实体任务是唯一没有调度层自动重试的环节。**

### 3.2 失败原因分类与当前行为

| 错误类型 | 当前行为 | 是否适合自动重试 |
| --- | --- | --- |
| 截断 / JSON 不可解析 | 服务层 1 次；角色/场景/世界主进程再 1 次；**物品无纠错分支，直接失败**（`:1935` 的 `!received&&!feedback`） | 适合（需补物品分支） |
| schema / 字段结构无效 | 主进程 1 次纠错后失败 | 适合有限次 |
| 证据定位失败（no-match 等） | 主进程 1 次纠错后失败 | 适合有限次 |
| 归属/上级/关系与清单不一致 | 主进程 1 次通用纠错后失败 | 适合有限次 |
| 语义引用无效（本文问题一） | 提交阶段直接失败，不重试 | 需先修引用收尾，否则重试同样失败 |
| 超时 / 网络 / 5xx / 429 | 请求层耗尽后**直接判死** | **适合，但当前完全缺失** |
| 402 配额/余额、内容审核 | `retryScope:'none'`，不重试（docs/555） | 不适合（重试无效） |
| 授权 / 模型变更 / 暂停 / 预算 / 持久化 | 立即抛出或停止（docs/590、243） | 不适合（需作者处理） |

### 3.3 缺口

1. 实体任务没有调度层自动重试，失败即等作者点「重试」。
2. 传输/超时类在实体阶段无自动重试。
3. 物品缺截断/JSON 纠错分支。
4. 手动重试不带上次错误原因（`delete t.error` 后全新请求），不利用错误反馈，也不缩批（`desktop/main/novel-import.ts:676`）。
5. 可恢复错误与确定性错误共用同一终态 `failed`，UI 无法区分。

既有结论需遵守：确定性错误（预算、配额、授权、持久化）不重试；docs/590 审核指出「重试 5 次只是让用户多等」，因此重试次数必须有限且可见。

## 4. 问题三：无法跳过的环节

### 4.1 现有可用的跳过

- 单卡「跳过」、底栏「跳过失败项并继续（N）」（`NovelImportWizard.tsx:179,186`；`desktop/main/novel-import.ts:671-679`），跳过项记入 `w.skipped` 并在校验页列出（`:207`）。
- 识别步骤失败可「跳过此步骤」；空清单可「接受遗漏并继续」；场景归属待确认项自动 deferred。
- 未选类别整步跳过（`desktop/core/novel-import-wizard.ts:15-25`）。

### 4.2 没有出口的阻断点

| 阻断场景 | 当前表现 | 能否继续 |
| --- | --- | --- |
| 导入步收尾抛错（问题一） | 顶部错误条 + 底栏「停止导入 / 返回修改选择 / 暂停」 | **不能**（原地无入口） |
| 行步骤 17–20 失败 | 提示 + 「返回修改选择」「重试」 | **不能跳过**（`NovelImportWizard.tsx:190-191`；`wizard-redetect` 守卫 `:650`） |
| 校验页 `chapters` / `scope` / `lines` / `touches` 未通过 | 该行无任何按钮；仅场景目标路径下「保存作品」被禁用 | **不能** |
| 校验页仅场景目标且无复核状态 | 提示「请先处理标出的问题」，保存禁用 | **不能** |
| `detect-struct` 失败后点重试 | 落入通用 waiting 分支，界面转圈且不再有失败态（`:761`） | 实际卡住 |

注：`docs/novel-import-wizard/02-product.md:155` 写「有未处理问题时保存不可用」，与 `docs/539` 及现行实现（`wizardChapterReview` 路径下可保存，只保留已成功导入的内容）不一致，需一并对齐。

## 5. 修复方向（待 UI 审核确认后进入技术方案）

### 5.1 引用收尾不再卡死

1. **扩展降级范围**：把 `resolveWizardReferences` 从「仅 `schema===2` 当前种类的关系与父级」扩展到全部产物、全部引用类型（知识字段 `characterId`/`sceneId`/`itemId`、角色关系、场景/世界父级、世界线 `parentId`/`people`、叙事线 `narrator`/`refs`），无效引用**去掉外键、保留文字**，并写入 `w.dropped` 在校验页列出。这与既有语义一致（关系降级为纯名字、父级降级为顶层）。
2. **收尾不再抛错**：步骤收尾路径改为「降级 + 记录」，不因非 source 产物引用无效而抛；保存与发布的严格校验（`assertPlan`）保持不变。
3. **步骤级失败兜底**：任何步骤收尾抛错都写 `stepState='failed'` + `stepError`（而不是全局 `phase='failed'` 死局），UI 提供「重试本步」「跳过本步并继续」「返回修改选择」。

### 5.2 自动重试

1. 实体任务增加调度层有限自动重试（建议 3 次，退避 0 / 2 / 5 秒），只对可恢复错误生效；402 配额、授权/模型变更、预算、持久化、暂停/取消、确定性本地错误立即失败。
2. 重试请求附带上次错误原因；物品补齐截断/JSON 纠错分支。
3. UI 显示「第 n / N 次重试」与最终失败原因；耗尽后才出现「重试 / 跳过」。手动重试同样带原因。

### 5.3 全流程可跳过

1. 导入步、行步骤、识别步的步骤级失败统一提供「跳过本步并继续」。
2. 校验页任何未通过项都不阻断保存：保存时只保留已成功导入的内容，被降级/跳过的内容在校验页与导入记录中列出。
3. 所有跳过与降级统一进入 `w.skipped` / `w.dropped`，并在完成页与导入记录中可见。

## 6. 待用户确认的设计决定

| # | 决定 | 建议 |
| --- | --- | --- |
| D1 | 引用无效时如何处理 | 去掉无效外键、保留文字与资料本体（降级），不丢弃整条资料 |
| D2 | 自动重试次数与退避 | 最多 3 次，间隔 0 / 2 / 5 秒；确定性错误不重试 |
| D3 | 校验未通过时是否允许保存 | 允许，只保存已成功导入的内容，并列出被跳过/降级项 |
| D4 | 「跳过本步并继续」覆盖范围 | 导入步、行步骤、识别步全部覆盖 |

## 7. 证据索引

- 卡死链路：`desktop/main/novel-import.ts:1096,1103-1120,2301,302`；`desktop/core/novel-import-semantic-state.ts:57-74`；`desktop/core/novel-import-semantics.ts:53-61,246-267,302-311`；`desktop/main/novel-import-scene-identity.ts:77`；`desktop/service/novel-import-publish.ts:83`。
- 失败与重试：`desktop/main/novel-import.ts:179,226-228,1080-1082,1230-1242,1899-1908,1926-1938`；`src/lib/ai/generate.ts:252-280`；`src/lib/ai/network-retry.ts`；`desktop/service/novel-import-ai.ts:406`；docs/243、493、502、506、509、525、528、555、590、615。
- 跳过与继续：`src/components/desktop/NovelImportWizard.tsx:50-53,123,148,169-187,190-191,193-211`；`desktop/main/novel-import.ts:650,671-679,684-712,1817,1968-2002,2112-2126`；`desktop/core/novel-import-wizard.ts:15-25`；`desktop/core/novel-import-wizard-checks.ts:18-26`；docs/novel-import-wizard/02-product.md、03-ui-design.md、04-ui-review.md、09-code-review.md。
- 历史相关方案：docs/486（场景卡住的另一根因：待确认场景任务永不就绪，已修）、docs/509（主世界未完成时重试设定报同一引用错误，已修）、docs/590（行步骤自动重试）。
