# 技术方案：选了「正文抽卡」就立刻抽卡（v3 最终版）

日期：2026-12-18
对应调研：`01-research.md`；两轮独立审核及处理见 `05-reviews.md`

## 1. 目标与边界

**目标**：作者在任务菜单选择「正文抽卡」后，本回合立刻为该章抽卡（默认 3 份候选），不再先直写正文、不再在抽卡前反问下一步。

**保留边界**：叙事卡不足时仍可补卡/提案/请作者采用；章纲缺正式认可时仍可 `requestStoryApproval`；**抽卡成功后仍按三点十 3.5 紧跟候选卡片用问答面板请作者选稿**；其它任务行为不变；候选不自动采用、字数闸与批次幂等不变。

## 2. 改动 A：口径统一为「正文抽卡」

| 文件 | 改动 |
| --- | --- |
| `src/lib/story-task.ts` | `STORY_TASK_TOOL_HINTS.writing = ["getOutline","checkChapterNarrative","approveOutline","drawChapterCandidates","getChapterCandidates"]` |
| `src/lib/services/chat-action.ts` | ① 新增 `writingTaskNote(action)` 抽卡指令块（替换原「先 approveOutline 再 generateChapterContent」）；② `actionToolHints` 对 writing 不再追加 `completeStoryTask`；③ `hasActionReceipt`：`writing` 只认 `drawChapterCandidates` 成功回执（章节匹配且 `draw.candidates` 非空） |
| `src/lib/ai/next-step-directive.ts` | 新增 `action` 入参；`storyTask/writing` 返回 `null`（不走「只给一个工具 + 丢弃系统提示与历史」的极简分支，改由闸门驱动） |
| `src/lib/prompts/chat-system.ts`、`chat-system-compact.ts` | 追加「任务菜单已授权」例外句，**以服务端闸门状态为准**：闸门生效时不再问成本、不再重复认可；提示还差一次认可时仍按三点十 2 先 `requestStoryApproval` |

## 3. 改动 B：确定性闸门 `src/lib/services/writing-draw-gate.ts`

```ts
export const WRITING_INTERACTION_TOOLS = ["askUserQuestion","proposePlan","requestStoryApproval","requestContentApproval","requestStoryRemoval","completeStoryTask"]
export const WRITING_DRAW_ALLOWED_WRITE_TOOLS = ["approveOutline","drawChapterCandidates"]
export type WritingDrawGate =
  | { phase: "pre-draw"; chapterId; status; version; next: { tool: "approveOutline" | "drawChapterCandidates"; args }; blocked; note }
  | { phase: "select"; chapterId; blocked; note }
  | { phase: "approval"; chapterId; blocked: []; note }
export async function writingDrawGate(input: { userId; novelId; action; turnId; attemptId; toolNames }): Promise<WritingDrawGate | null>
```

### 3.1 判定顺序

1. 非 `storyTask/writing`、或 `targetKey` 解析不出章节、或章节不属于本作品 → `null`；
2. **按回合**取事实：本回合所有 attempt 的 `subAgentRun(agentKind="writer")` 数量、本回合 `drawChapterCandidates` 审计行（成功且 `output.draw.candidates` 非空）、本回合成功的 `askUserQuestion` 数量；
3. 已成功抽卡：若本回合尚未成功问过选稿 → `select`（只放行读工具 + `askUserQuestion`）；已问过 → `null`；
4. 已真正开抽（存在 writer 子代理运行）但未产出候选 → `null`（放行，让模型如实汇报或提问）；
5. 尚未开抽：`assessChapterNarrative` 非 ready → `null`；`assertChapterOutlineEvidence` 抛 `STORY_OUTLINE_APPROVAL_REQUIRED` → `approval`（不拦截，只给指令）；其它错误 → `null`；
6. 其余 → `pre-draw`：`next` 按章状态给出**精确参数**（`OUTLINE` → `approveOutline{targetType:"CHAPTER_OUTLINE",targetId}`；否则 `drawChapterCandidates{chapterId,expectedVersion}`），`blocked = 全部工具 − 读工具 − {approveOutline, drawChapterCandidates}`。

> 「真正开抽」用 writer 子代理运行判定：`drawChapterCandidates` 在全部前置校验（章节存在、章状态、版本、叙事卡）通过后才创建它；
> 因此参数/前置类失败**不会**解除闸门，真实生成失败才会放行。统计按**回合**而非 attempt，避免重试/续跑后重新锁死。

### 3.2 接入点

- `desktop/handlers/chat/route.ts` `prepareStep`：按 `blocked` 过滤本步工具；`pre-draw` 时只给 `next.tool` 一个工具；闸门 `note` 同时注入系统提示与最后一条用户消息；闸门生效时不走精简档极简分支；
- `src/lib/services/chat-tool-execution.ts` `bindChatTools` 入口（审计行创建之前）：命中 `blocked` → 返回 `{ ok: false, code: "WRITING_DRAW_REQUIRED", message: gate.note }`，不产生工具审计行。

## 4. 改动 C：停止条件

`src/lib/chat-parts.ts` `stopForInteraction`：「问答调用 ≥2 次即停」保留原有保护，但**排除** `code === "WRITING_DRAW_REQUIRED"` 的结果——被闸门拦下的「先问下一步」不会终止回合。

## 5. 改动 D：夹具扩展

`tests/helpers/chapter-draw-fixture.ts` 增加 `status?: "OUTLINE" | "REVIEWED"` 与 `withCards?: boolean`。

## 6. 风险与回滚

- 闸门只在服务端可证明「可抽卡 / 已抽卡待选稿 / 仅差一次认可」时生效，其余一律 `null`；
- 参数/前置失败时闸门保持，但 `hasRepeatedToolFailure`（同参三次）与 32 步上限仍防止空转；
- 改动集中在 8 个既有文件 + 1 个新文件 + 夹具扩展；回滚即还原这些位置。
