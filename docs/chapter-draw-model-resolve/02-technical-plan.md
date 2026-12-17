# 技术方案：正文抽卡模型探测不再要求配置模型

日期：2026-12-17
对应调研：`01-research.md`（已按独立审核意见修订）

## 1. 目标与边界

**目标**：模型已配置并被选中时，正文抽卡（及所有经 `prepareChapterGeneration` 的章节正文生成入口）正常产出候选，且全程不弹出任何「去配置模型」引导。

**边界（不改动）**：

- 主进程权威判定 `desktop/main/model-service.ts`、引导发送 `desktop/main/model-guidance.ts`、弹窗 `ModelRequiredDialog.tsx` 一律不动；
- 「显式 null = 作者明确未选 = 继续阻断」的既有语义不动（`docs/model-resolve-healing` 约束）；
- 审核模型绝不隐式回退文本模型、冻结快照语义不动；
- 抽卡前置（叙事卡 ready、章纲评审与认可）、候选不自动采用、写入围栏等一律不动；
- **不改** `desktop/handlers/chat/route.ts:263` 的 `scope.resolvedModel`（它不含 `runtime`）。把 `runtime` 纳入作用域会连带改变 `generate.ts` 中 `!!resolved.runtime` 的本地预算与截断判定，影响面超出本次缺陷，单独评估。

## 2. 唯一改动点：`src/lib/services/chapter.ts`

把第 115 行的探测换成「与生成同源、绝不弹窗、绝不中断」的尽力而为探测：

```ts
/**
 * 本地小窗口收缩所需的运行时事实（docs/621 C7）。
 * 只做尽力而为的探测：与本次生成实际使用的模型同源，且绝不因此弹模型引导或中断生成。
 * - 聊天回合内：复用本轮已解析模型的授权快照（与 streamGeneration 同一个模型），不再向主进程请求解析；
 * - 回合外（面板直连生成）：按冻结/全局任务默认取模型 id，用 selection 意图解析（失败不发引导）；
 * - 没有可用 id 时不发起任何解析；任何失败都降级为「不收缩上下文」。
 */
async function chapterGenerationRuntime(userId: string) {
  try {
    const execution = currentChatExecution()
    if (execution?.userId === userId && execution.resolvedModel) {
      return await resolveLocalRuntime(snapshotForRecord(execution.resolvedModel.modelRecord))
    }
    const defaults = execution?.userId === userId && execution.taskDefaults ? execution.taskDefaults : await taskDefaults()
    const modelId = modelIdForRole(defaults, "text")
    if (!modelId) return undefined
    return await resolveLocalRuntime(await resolveLocalModel(userId, "text", modelId, "selection"))
  } catch {
    return undefined
  }
}
```

调用处：

```ts
const runtime = await chapterGenerationRuntime(userId)
```

新增 import：`snapshotForRecord`（`@desktop/service/models`）、`taskDefaults`（`@desktop/service/task-defaults`）、`modelIdForRole`（`@desktop/shared/task-defaults`）。

### 2.1 三条硬约束如何被满足

| 约束 | 做法 | 依据 |
| --- | --- | --- |
| 与实际生成模型同源 | 回合内用 `execution.resolvedModel` 的授权快照；回合外用 `modelIdForRole(defaults,"text")`，与 `getModelForUser` 同一取值口径 | `src/lib/ai/provider.ts:33-35` |
| 绝不弹模型引导 | 回合内零 `model.resolve`；回合外用 `intent: "selection"`；无可用 id 时零 RPC | `desktop/main/model-guidance.ts:8`（selection 失败不发通知） |
| 绝不中断生成 | 整段 `try/catch` 返回 `undefined`（不再依赖参数位 `.catch`） | `01-research.md` §4.2 |

**两点必须如实说明：**

1. `intent: "selection"` 只保证**不发通知**，RPC 仍然 reject（`desktop/main/index.ts:408` 照常抛错），所以必须由 `try/catch` 吞掉；
2. 回合内并非「复用已解析的 runtime」：`route.ts:263` 装配的 `resolvedModel` 不含 `runtime`，因此仍会按授权快照做一次**带缓存**的端点探测（`probeLocalRuntime` 成功缓存 10 分钟 / 失败 60 秒）。

### 2.2 行为矩阵

| 场景 | 探测 | 生成 | 作者可见 |
| --- | --- | --- | --- |
| 已配置 + 已选中（custom 本地模型） | 授权快照 → 端点探测 → 真实窗口 → 收缩 | 成功 | 无弹窗，抽卡出卡 |
| 已配置 + 已选中（provider ≠ custom） | `resolveLocalRuntime` 立即 `undefined`，**不发任何探测** | 成功 | 无弹窗，抽卡出卡 |
| 回合已解析模型、快照 id 为 null | 授权快照分支 → 不向主进程解析 | 成功（用回合模型） | 无弹窗 |
| 回合外、任务默认为 null（未配置/未选） | **零 RPC**，直接 `undefined` | 真实链路报 `MODEL_NOT_SELECTED` | 恰好一次真实引导 |
| 回合外、默认 id 已失效 | selection 不自愈 → 降级不收缩（不弹窗） | 真实链路 invoke 自愈后成功 | 无弹窗 |
| 探测异常（快照缺失/端点探测失败） | 降级 `undefined` | 与现状一致继续生成 | 无弹窗 |

### 2.3 已知边界（不掩盖）

- `intent: "selection"` 关闭了主进程对失效 id 的自愈（`model-service.ts:69`），因此回合外「默认 id 已失效」时探测会降级为不收缩，而真实生成仍按 invoke 自愈成功——**只损失收缩精度，不产生弹窗或失败**；
- 收缩后仍超限仍抛 `MODEL_CONTEXT_OVERFLOW`（`chapter.ts:117` 不变）；
- 非 custom 文本模型（预设供应商）不触发任何 `/api/show` 探测；`provider: "custom"` 的远端 OpenAI 兼容端点会被真实探测一次（`isCustomTextModel` 只看 provider+kind，不看是否回环）。

## 3. 测试策略

见 `03-test-cases.md`：集成用例（真实 Workspaces + 真实主进程模型服务 + 夹具供应商响应）覆盖回归，E2E 脚本（真实 ollama）覆盖真实目标系统。两者共用同一份抽卡就绪夹具 `tests/helpers/chapter-draw-fixture.ts`，避免两套夹具漂移。

## 4. 风险与回滚

- 改动集中在单文件单函数；失败降级路径（`undefined` → 不收缩）与 docs/621 C7 之前的既有行为一致；
- 若需回滚，还原 `chapter.ts` 该函数与 import 即可，其余文件无改动。
