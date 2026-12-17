# 调研：已配置并选中模型，正文抽卡却要求再次配置模型

日期：2026-12-17
状态：调研完成，结论均附源码位置与真实运行证据

## 1. 问题现象

作者在「作品创作」流程中选择「正文抽卡」，此时：

- 设置中已配置可用大语言模型，且会话/任务中已选中该模型（截图对话顶部显示 DeepSeek-V4.1-Flash 正在正常应答）；
- 参谋却回报系统原话「请先选择用于此任务的模型」，并要求作者到界面上给「章节正文生成」选定模型；
- 界面同时弹出「当前任务没有可用模型 / 当前任务尚未选择文本模型。请在任务中选择，或为新任务配置默认模型。」+「去配置模型」。

即：模型明明已配置并选中，抽卡仍然失败并要求再次配置。

## 2. 真实复现证据（修复前）

脚本 `scripts/verify-chapter-draw-model.ts`：真实 Workspaces(PGlite) + 真实 `ModelRepository`/`ModelService`/`ModelGateway` + 真实本地 ollama 模型（qwen2.5:0.5b）+ 真实对话回合作用域 + 真实 `drawChapterCandidates` 工具。运行结果（Node v24.18.0）：

```json
{
  "status": "failed",
  "tool": { "ok": false,
    "message": "本组 3 份候选全部生成失败：沉浸氛围（请先选择用于此任务的模型）；情节推进（请先选择用于此任务的模型）；人物张力（请先选择用于此任务的模型）" },
  "notices": [ { "type": "model-required", "role": "text", "code": "MODEL_NOT_SELECTED" } ×3 ],
  "resolves": [
    { "role": "text", "intent": "invoke", "id": "9b14c622-…", "ok": true },
    { "role": "text", "intent": "invoke", "id": null, "ok": false },
    { "role": "text", "intent": "invoke", "id": null, "ok": false },
    { "role": "text", "intent": "invoke", "id": null, "ok": false }
  ]
}
```

三点结论直接对应用户所见：

1. **同一轮里带所选模型 id 的解析是成功的**（`resolves[0].ok = true`）——模型配置本身没有任何问题；
2. **失败的三次解析全部携带 `id: null`**——抽卡链路自己把「未选择」硬塞给了主进程；
3. **主进程因此连发 3 条 `model-required` 引导**——这就是「让用户再次配置大模型」的弹窗来源。

## 3. 失败链路（逐段核实）

1. 工具入口 `src/lib/ai/tools.ts:1837` `drawChapterCandidates` → `src/lib/services/chapter-draw.ts:177` 对每个角度并发调用 `prepareChapterGeneration`；
2. `src/lib/services/chapter.ts:115`：

   ```ts
   const runtime = await resolveLocalRuntime(await resolveLocalModel(userId, "text", null)).catch(() => undefined)
   ```

   这是 docs/621 C7「本地小窗口按安全预算收缩章节上下文」新增的运行时探测，**显式传入 `null`**；
3. `desktop/service/models.ts:38-43` `resolveLocalModel`：`id !== undefined` 即随 RPC 携带，`null` 被原样送到主进程；
4. `desktop/main/model-service.ts:66-67`：

   ```ts
   const id = selection.id === undefined ? state.settings.agent[roleKey] : selection.id
   if (!id) throw new ModelAuthorizationError(… ? "MODEL_NOT_SELECTED" : "MODEL_NOT_CONFIGURED")
   ```

   **显式 `null` 的语义是「作者明确没有选择模型」**，主进程不会回退到当前默认，直接抛 `MODEL_NOT_SELECTED`；
5. `desktop/main/index.ts:406-408`：`model.resolve` 失败即 `modelFailureNotice(error, value)` 并 `send(notice)`；`desktop/main/model-guidance.ts:5-11` 对 `intent: "invoke"` + `role: "text"` 放行 → 渲染端 `ModelRequiredDialog.tsx:16` 弹出「当前任务尚未选择文本模型…去配置模型」；
6. `desktop/service/models.ts:46` 把错误码翻译成作者文案「请先选择用于此任务的模型」。

## 4. 根因

### 4.1 主因：探测把「未选择」当成参数硬传（`chapter.ts:115`）

该行只为拿到本地模型的 `contextWindow` 做上下文收缩，却用 `resolveLocalModel(userId, "text", null)` 发起**正式调用语义（intent=invoke）**的模型解析。显式 `null` 在主进程等于「本任务未选择模型」，与作者是否已配置、是否已选中完全无关——因此 100% 必然失败。

### 4.2 次因：`.catch(() => undefined)` 实际不生效

`await resolveLocalRuntime(await resolveLocalModel(...)).catch(() => undefined)` 中，`await resolveLocalModel(...)` 位于**参数位置**：它抛错时 `resolveLocalRuntime` 根本不会被调用，外层 `.catch` 也就拿不到任何 Promise，异常直接冒出 `prepareChapterGeneration`。最小验证：

```
$ node -e '… await resolveLocalRuntime(await resolveLocalModel()).catch(() => undefined) …'
PROPAGATED: MODEL_NOT_SELECTED
FIXED-SWALLOWED undefined      # 改成 .then(resolveLocalRuntime).catch(...) 才被吞掉
```

于是 3 个角度全部以 `MODEL_NOT_SELECTED` 失败 → `chapter-draw.ts:208-210` 抛 `DRAW_FAILED` → `tools.ts:1906-1910` 以 `fail(err)` 回给参谋，正是截图中那句「系统原话」。

### 4.3 放大：即使 `.catch` 生效，弹窗依然会弹

主进程在 `model.resolve` 失败时**先发通知再抛错**，与 worker 是否吞掉错误无关。只要该探测还用 `intent: "invoke"`，任何一次探测失败都会弹「去配置模型」；同时 `runtime` 变成 `undefined`，docs/621 C7 的小窗口收缩被静默关闭。

## 5. 影响面

`prepareChapterGeneration` 是所有正文生成入口的公共前置，全部经由 `chapter.ts:115`：

| 入口 | 位置 | 现状 |
| --- | --- | --- |
| 正文抽卡（对话工具） | `src/lib/ai/tools.ts:1837` → `chapter-draw.ts:177` | 必然失败 + 弹窗 |
| 写手直写（对话工具 `generateChapterContent`） | `src/lib/ai/tools.ts:1956` | 必然失败 + 弹窗 |
| 正文面板直接生成（SSE 路由） | `desktop/handlers/novels/[id]/chapters/[chapterId]/generate/route.ts:49` | 必然失败 + 弹窗 |
| 正文改进（`improveChapterContent`） | `src/lib/services/content-improvement.ts:109` | **不在本范围**：直接 `getModelForUser` + `streamGeneration`，不经 `prepareChapterGeneration` |

即：**只要走到 `prepareChapterGeneration`，无论模型是否配置、是否选中，都会被要求再次配置模型**。与模型供应商、模型类别、是否本地模型均无关（非本地模型同样在探测阶段就失败）。

## 6. 排除项（已核实不是原因）

- 模型配置/密钥/连通性：同轮带所选 id 的解析成功（证据 §2）。
- 会话冻结快照陈旧（`docs/model-resolve-healing`）：本例快照 `textModelId` 正是所选模型；且失败解析根本没有带 id。
- 其他调用点：全仓 `resolveLocalModel(` 调用点已逐个核对。**唯一把字面量 `null` 写死进「尽力而为探测」的就是 `chapter.ts:115`**；
  其余调用点（`src/lib/ai/provider.ts:35/65`、`src/lib/ai/image.ts:29`、`src/lib/services/selection-ai.ts`、`chat-turn.ts:45` 等）传入的是 `modelIdForRole(...)` 的返回值或具体 id——
  它们是**真实调用**，快照为 `null` 时按「作者明确未选」阻断是既有正确语义，不属于本缺陷。
- 抽卡前置（叙事卡 ready、章纲评审与认可）：E2E 夹具中 `assessChapterNarrative` 与 `assertChapterOutlineEvidence` 均已通过，失败发生在其后的模型探测。

## 7. 修复方向

探测必须满足三条：

1. **与本次生成实际使用的模型一致**（聊天回合内直接复用本轮已解析模型；回合外按冻结/全局任务默认取 id），绝不传显式 `null`；
2. **绝不因探测失败弹模型引导**：改用 `intent: "selection"`（`model-guidance.ts:8` 对 selection 失败不发通知）；
3. **绝不因探测失败中断生成**：用 `try/catch` 包住整段（不再依赖参数位 `.catch`），失败降级为「不收缩上下文」。

详见 `02-technical-plan.md`。
