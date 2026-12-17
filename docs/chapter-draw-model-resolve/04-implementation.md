# 实现：正文抽卡模型探测修复

日期：2026-12-17
对应方案：`02-technical-plan.md`；用例：`03-test-cases.md`

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/lib/services/chapter.ts` | **唯一产品代码改动**：新增 `chapterGenerationRuntime(userId)`；原第 115 行改为调用它；新增 import `snapshotForRecord`、`taskDefaults`、`modelIdForRole` |
| `tests/helpers/chapter-draw-fixture.ts` | 新增抽卡就绪夹具（集成用例与 E2E 共用） |
| `tests/integration/chapter-draw-model-resolution.test.ts` | 新增集成用例 CD-I01..I06 |
| `scripts/verify-chapter-draw-model.ts` | 新增真实目标系统 E2E 脚本 |

未改动：主进程 `model-service.ts` / `model-guidance.ts` / `index.ts`、渲染端 `ModelRequiredDialog.tsx`、`desktop/handlers/chat/route.ts`、抽卡服务 `chapter-draw.ts`、工具 `tools.ts`。

## 2. 关键代码

```ts
/**
 * 本地小窗口收缩所需的运行时事实（docs/621 C7）。
 *
 * 只做尽力而为的探测：与本次生成实际使用的模型同源，且绝不因此弹模型引导或中断生成。
 * - 聊天回合内：复用本轮已解析模型的授权快照（streamGeneration 用的同一个模型），不再向主进程请求解析；
 * - 回合外（面板直连生成）：按冻结/全局任务默认取模型 id，用 selection 意图解析（失败不发 model-required 引导）；
 * - 没有可用 id 时不发起任何解析；任何失败都降级为「不收缩上下文」，由真正的生成链路决定成败。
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

调用处（`prepareChapterGeneration` 内）：

```ts
const runtime = await chapterGenerationRuntime(userId)
```

## 3. TDD 记录

### 3.1 红（修复前）

- 集成用例：`node --import tsx --test tests/integration/chapter-draw-model-resolution.test.ts` → **EXIT=1**，6 条子用例全部失败，栈顶一致指向 `src/lib/services/chapter.ts:115`（`MODEL_NOT_SELECTED` / 「请先选择用于此任务的模型」）；
- 真实 E2E：`node --import tsx scripts/verify-chapter-draw-model.ts` → 工具 `ok=false`（「本组 3 份候选全部生成失败：沉浸氛围（请先选择用于此任务的模型）…」）、**3 条 `model-required` 通知**、**3 次 `id: null` 解析**（证据见 `01-research.md` §2）。

### 3.2 绿（修复后）

- 集成用例 7/7 通过（6 条子用例 + 父用例）；
- `npm run typecheck` 通过；
- 真实 E2E（真实 ollama）通过：3 份候选均有正文、0 条通知、0 次 `id: null` 解析、正文未被写入（证据见 `06-verification.md`）。

## 4. 执行命令

```
npm test                                                        # 单元 + 集成（含新增 CD-I01..I06）
npm run typecheck
node --import tsx scripts/verify-chapter-draw-model.ts          # 真实 ollama E2E（E2E_MODEL / E2E_ENDPOINT 可覆盖）
```
