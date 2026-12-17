# 测试用例：正文抽卡任务的执行口径与闸门（v3 最终版）

日期：2026-12-18
对应方案：`02-technical-plan.md`

## 1. 夹具

`tests/helpers/chapter-draw-fixture.ts`：`status?: "OUTLINE" | "REVIEWED"`（默认 REVIEWED）、`withCards?: boolean`（默认 true）。

## 2. 用例

| 编号 | 层级 | 场景 | 断言 |
| --- | --- | --- | --- |
| WD-U01 | 单元 | `actionToolHints(writing)` | 恰为抽卡链；不含直写与抽卡前会被拦的工具；其它子任务仍追加 `completeStoryTask` |
| WD-U02 | 单元 | `chatActionNote` 的 writing 块 | 含 `checkChapterNarrative` / `approveOutline` / 「使用它返回的 version」/ `drawChapterCandidates` / 禁止项 / 「菜单选择即视为已确认本次成本与本章大纲认可」；旧直写指令消失 |
| WD-U03 | 单元 | `hasActionReceipt`（writing） | 只认抽卡成功回执；直写、读候选、抽卡失败、空候选、章节不匹配、仅问答都不算 |
| WD-U04 | 单元 | `nextStepDirective({action: writing})` | 返回 `null`；非写作动作行为不变 |
| WD-U05 | 单元 | `stopForInteraction` | 闸门拦下的问答（`WRITING_DRAW_REQUIRED`）两次也不终止；普通失败两次仍终止；成功问答立即终止 |
| WD-U06 | 单元 | 两档系统提示 | 都含「任务菜单选择「正文抽卡」」「菜单选择即视为已确认本次成本与本章大纲认可」「不再用 askUserQuestion 确认成本」 |
| WD-I01 | 集成 | 可抽卡（REVIEWED）+ 未开抽 | `pre-draw`，`next = drawChapterCandidates{chapterId, expectedVersion}`；全部交互工具与除 approve/draw 外的写工具被拦；读工具与 approve/draw 不被拦；note 含真实章节与版本 |
| WD-I02 | 集成 | 章状态 `OUTLINE` + 未开抽 | `pre-draw`，`next = approveOutline{targetType:"CHAPTER_OUTLINE", targetId}` |
| WD-I04 | 集成 | 叙事卡未就绪 | `null` |
| WD-I05 | 集成 | 非写作动作 / 无动作 | `null` |
| WD-I06 | 集成 | 已真正开抽但未产出候选 | `null` |
| WD-I09 | 集成 | 章纲缺作者正式认可 | `approval`，`blocked` 为空，note 要求先 `requestStoryApproval` |
| WD-I07/I11/I12 | 集成 | 执行层兜底 + 端到端 | 抽卡前 `askUserQuestion` 返回 `WRITING_DRAW_REQUIRED` 且无审计行；`approveOutline` 后 note 的 `expectedVersion` 刷新；抽卡成功产出 3 份候选；抽卡后进入 `select`，`completeStoryTask` 被拦、`askUserQuestion` 放行 |
| WD-I10 | 集成 | 同回合另一 attempt 已成功抽卡 | 闸门按回合进入 `select`，不回到抽卡前 |
| WD-E01 | E2E（真实路由） | `scripts/verify-writing-draw-flow.ts`：进程内驱动真实 `POST /api/chat`（无 HTTP 监听）+ 真实工具执行 + 真实抽卡；夹具供应商：第 1 步按闸门指令抽卡、第 2 步问选稿 | ① 首轮下发工具只有 `drawChapterCandidates`，且系统提示/末条用户消息带闸门指令与精确参数；② 抽卡前无任何问答审计行；③ 抽卡成功且 3 份候选均有正文；④ 回合 `waiting_user`，交互带 `drawRedraw`（选稿面板）；⑤ 章节正文未被写入 |

## 3. 执行口径与局限

- 单元/集成随 `npm test` 运行；E2E：`node --import tsx scripts/verify-writing-draw-flow.ts`；
- **夹具供应商响应不代表真实模型**：E2E 证明的是「服务端不让模型先问、给了唯一动作与精确参数、抽卡后要求选稿」，模型是否照做由闸门（服务端强制）与提示共同保证；
- 执行层兜底（`WRITING_DRAW_REQUIRED`）由 WD-I07 覆盖；E2E 中模型直接按指令抽卡，因此未触发该分支。
