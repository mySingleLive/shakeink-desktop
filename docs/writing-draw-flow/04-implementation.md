# 实现：选了「正文抽卡」就立刻抽卡

日期：2026-12-18
对应方案：`02-technical-plan.md`（v3）；用例：`03-test-cases.md`（v3）

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/lib/story-task.ts` | `STORY_TASK_TOOL_HINTS.writing` 改为抽卡链 |
| `src/lib/services/chat-action.ts` | 新增 `writingTaskNote`；`actionToolHints` 对 writing 不追加 `completeStoryTask`；`hasActionReceipt` 对 writing 只认抽卡成功回执 |
| `src/lib/ai/next-step-directive.ts` | 新增 `action` 入参，writing 返回 `null` |
| `src/lib/chat-parts.ts` | `stopForInteraction` 的「问答 ≥2 次即停」排除 `WRITING_DRAW_REQUIRED` |
| `src/lib/prompts/chat-system.ts`、`chat-system-compact.ts` | 追加「任务菜单已授权」例外句（以闸门状态为准） |
| `src/lib/services/writing-draw-gate.ts` | **新增**：三态闸门（`pre-draw` / `select` / `approval`） |
| `src/lib/services/chat-tool-execution.ts` | `bindChatTools` 入口闸门：命中返回带错误码的工具结果，不产生审计行 |
| `desktop/handlers/chat/route.ts` | `prepareStep` 按闸门过滤工具、注入指令、只给本步唯一动作 |
| `tests/helpers/chapter-draw-fixture.ts` | 新增 `status` / `withCards` 选项 |
| `tests/unit/writing-draw-flow.test.ts` | 新增 WD-U01..U06 |
| `tests/integration/writing-draw-gate.test.ts` | 新增 WD-I01..I12 |
| `scripts/verify-writing-draw-flow.ts` | 新增真实路由 E2E |

## 2. 闸门关键实现

```ts
// 「真正开抽」按回合统计：writer 子代理运行 + 回合级成功抽卡回执
const [writerRuns, draws, asked] = await Promise.all([
  prisma.subAgentRun.count({ where: { novelId, attemptId: { in: attemptIds }, agentKind: "writer" } }),
  prisma.chatToolExecution.findMany({ where: { turnId, toolName: "drawChapterCandidates" }, select: { status: true, output: true } }),
  prisma.chatToolExecution.count({ where: { turnId, toolName: "askUserQuestion", status: "succeeded" } }),
])
```

- `pre-draw`：`next` 给出**精确参数**（`OUTLINE` → `approveOutline{targetType,targetId}`；否则 `drawChapterCandidates{chapterId,expectedVersion}`），`blocked = 全部工具 − 读工具 − {approveOutline, drawChapterCandidates}`；
- `select`：抽卡成功且本回合未问过选稿 → 只放行读工具 + `askUserQuestion`；
- `approval`：章纲缺正式认可 → 不拦截，只给 `requestStoryApproval` 指令；
- 叙事卡未就绪 / 已开抽未产出 / 非写作动作 → `null`。

## 3. TDD 记录

- **红**：新增单元用例在实现前全部失败（工具提示仍含直写、指令块仍是旧文案、回执接受直写、writing 仍走精简档指令、闸门拦下的问答会终止回合、提示词无例外句）；
- **绿**：实现后单元 6/6；集成用例在修正两处测试自身问题后 9/9：
  - `prepare-writing` 不能由 `beginChatRequest` 直接提交（服务端要求走任务菜单），改用 `improve` 作为非写作动作样本；
  - 模拟「同回合更早 attempt」需真实存在的 `ChatAttempt`（外键），改为先建第二个 attempt 再写审计行；
- **E2E 过程中修正的夹具问题**（均属脚本自身，不是产品缺陷）：
  - 夹具模型最初用 custom 本地模型，供应商返回的极小 token 数触发本地模型「静默截断」保护 → 改用预设供应商；
  - 工具调用 SSE 需「角色块 → 工具调用块 → 结束块」分开发送（与仓库既有可用夹具一致）；
  - 参数匹配必须用消息原文而非 `JSON.stringify(messages)`（引号转义导致匹配失败并触发网络重试）；
  - 参数缺失时不再抛错（避免触发网络重试掩盖真实问题）。

## 4. 执行命令

```
npm test                                                        # 单元 + 集成（含新增 WD-U01..U06 / WD-I01..I12）
npx tsc --noEmit
node --import tsx scripts/verify-writing-draw-flow.ts          # 真实路由 E2E
```
