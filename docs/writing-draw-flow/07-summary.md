# 总结：选了「正文抽卡」就立刻抽卡

日期：2026-12-18

## 1. 结论

作者在任务菜单选择「正文抽卡」后，参谋不再先直写正文、也不再反问「下一步怎么走」：**本回合立刻为该章抽卡（默认 3 份候选），抽卡后紧跟候选卡片请作者选稿**。

根因是 `writing` 子任务在动作说明、工具预装、回执判定三处仍指向直写工具 `generateChapterContent`（与菜单文案「正文抽卡」和系统提示的三点十矛盾），模型照做后只产出 1 份候选，再因字数等问题反问作者。

## 2. 改动

| 文件 | 说明 |
| --- | --- |
| `src/lib/services/writing-draw-gate.ts`（新增） | 三态闸门：抽卡前只放行读工具 + `approveOutline`/`drawChapterCandidates`，并给出本步唯一动作与**精确参数**；抽卡成功后只放行读工具 + `askUserQuestion`（选稿）；缺正式认可时只给 `requestStoryApproval` 指令；叙事卡未就绪/已开抽未产出/非写作动作 → 不干预 |
| `src/lib/services/chat-action.ts` | writing 专用抽卡指令块；工具提示不再追加 `completeStoryTask`；回执只认抽卡成功 |
| `src/lib/story-task.ts` | writing 工具预装改为抽卡链 |
| `src/lib/ai/next-step-directive.ts` | 闸门生效时不走精简档极简分支；闸门未生效时仍给弱模型确定的下一步（`checkChapterNarrative`） |
| `src/lib/chat-parts.ts` | 闸门拦下的问答不终止回合；闸门拦截不算未解决失败 |
| `src/lib/ai/error-classification.ts` | `WRITING_DRAW_REQUIRED` 归为内部摩擦码 |
| `src/lib/services/chat-tool-execution.ts` | 执行层兜底：命中闸门返回带错误码的内部工具结果，不产生审计行 |
| `desktop/handlers/chat/route.ts` | `prepareStep` 按闸门过滤工具、注入指令、只给本步唯一动作 |
| `src/lib/prompts/chat-system.ts`、`chat-system-compact.ts` | 追加「任务菜单已授权」例外句（以闸门状态为准） |
| 测试与脚本 | `tests/unit/writing-draw-flow.test.ts`、`tests/integration/writing-draw-gate.test.ts`、`scripts/verify-writing-draw-flow.ts`、夹具扩展 |

## 3. 验证

- 单元 6/6、集成 9/9、`tsc --noEmit` 通过、提示词预算断言通过；
- 真实路由 E2E 通过：首轮只下发抽卡工具、立刻抽 3 份候选、随后选稿问答（带 `drawRedraw`）、回合 `waiting_user`、正文未写入；
- 全量 `npm test`：4882 通过；失败集合与改动前**逐条一致**（44 条唯一失败 + 1 个文件级超时，**0 新增**）。

## 4. 已知边界

- 闸门只在服务端可证明「可抽卡 / 已抽卡待选稿 / 仅差一次认可」时生效；叙事卡未就绪时仍走既有补卡→提案→作者采用闭环；
- 抽卡后的选稿问答由闸门强制要求先问，但**作者在面板采用候选**后闸门会放行（本批候选已无待选项时不再要求选稿）；
- `storyStepContext` 与动作说明通用段仍写「完成实际写入后 completeStoryTask」，与 writing 的闸门口径有措辞冲突——由闸门的工具过滤兜住，未改写（避免牵动既有提示词断言）；
- 夹具供应商不代表真实模型；真实模型是否照做由「服务端闸门 + 提示」共同保证。

## 5. 未验证

- 安装包与 Windows；真实模型端到端（本机默认 ollama 不可用；且避免真实密钥进入证据）。
