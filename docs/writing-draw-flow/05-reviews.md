# 独立审核记录

日期：2026-12-18
审核者：独立 verifier 子代理（只读，不修改项目文件）

## 1. 方案与用例审核（第一轮，v1）—— 结论：不通过

| 编号 | 问题 | 处理 |
| --- | --- | --- |
| B1 | 「可抽卡」漏了 `Chapter.status=OUTLINE` 与 `expectedVersion` 前置（真实菜单流程章常为大纲状态，须先 `approveOutline`，且它会推进版本）；夹具固定 `REVIEWED` 会假绿 | 闸门改为按章状态给出**精确下一步**：大纲状态 → `approveOutline{targetType,targetId}`，并要求用其返回的 version 抽卡；新增 `status` 夹具选项与 WD-I02/I08 |
| B2 | 精简档 directive 分支会丢弃系统提示/闸门指令/历史，且 writing 指令缺参数覆盖 | `nextStepDirective` 对 writing 返回 `null`（不走极简分支）；闸门指令直接给出精确参数；`prepareStep` 在闸门生效时只给本步唯一工具（保留系统提示与历史） |
| B3 | 「任何抽卡尝试失败即放行」过宽（参数/前置失败最常见），且 prepareStep 与执行层事实来源不一致 | 改为「真正开抽」= writer 子代理运行是否已创建 + 回合级成功抽卡回执；两层共用同一判定函数与同一 DB 事实；参数/前置失败保持闸门 |
| B4 | `stopForInteraction` 把两次被拦/失败的 `askUserQuestion` 当终止信号 | 闸门改为返回带 `WRITING_DRAW_REQUIRED` 错误码的工具结果；停止条件排除该错误码，同时**保留**「普通失败两次即停」的既有保护 |
| B5 | 与「抽卡成功后仍须请作者选稿（三点十 3.5）」矛盾 | 新增 `select` 阶段：抽卡成功后只放行读工具与 `askUserQuestion`，要求紧跟候选卡片选稿；E2E 断言交互带 `drawRedraw` |
| B6 | 系统提示要求首次抽卡先 `askUserQuestion` 确认成本 / 先 `requestStoryApproval` | 两档提示词追加「任务菜单已授权」例外句，并明确**以服务端闸门状态为准**（闸门提示还差认可时仍走 `requestStoryApproval`） |

## 2. 方案复审（v2）—— 结论：有条件通过

### 2.1 逐条复核

- B1 已解决；B3 已解决（补充：成功抽卡回执须按 `output.draw.candidates` 非空判定，不能只看审计状态）；B5 已解决；
- B4 已解决，但提醒「只计成功调用」会丢掉「入参错误最多修正一次」保护 → 已改为**排除闸门错误码**而非只计成功；
- B2 部分解决 → 闸门指令补精确参数；B6 部分解决 → 例外句改为以闸门状态为准，并新增 `approval` 阶段指令。

### 2.2 v2 引入的问题与处理

| 编号 | 问题 | 处理 |
| --- | --- | --- |
| N1 | 闸门事实按 `attemptId` 锚定，重试/续跑后会重新锁死 | 改为**按回合**统计（回合内所有 attempt 的 writer 运行 + 回合级抽卡回执），新增 WD-I10 |
| N2 | `stopForInteraction` 丢掉「入参错误最多一次」保护 | 见 B4 处理 |
| N3 | 闸门指令未给 `approveOutline` / `drawChapterCandidates` 的精确键值；白名单公式漏掉交互类非写工具 | `next.args` 给出精确参数；`blocked` 改为显式「交互工具集合 ∪（写工具 − {approveOutline, drawChapterCandidates}）」 |
| N4 | 抽卡后 3.5 无服务端兜底，弱模型可能先 `completeStoryTask` | 新增 `select` 阶段拦截 `completeStoryTask` 等，只放行读工具与 `askUserQuestion` |
| N5 | 文档把未完成事项写成已完成（夹具扩展、引用不存在的验证文档） | 夹具扩展已落地；`06-verification.md` 在验证阶段补齐 |

### 2.3 复审确认的其它事实

- `approveOutline` 只改章状态与版本，`chapter-outline` 产物指纹只含 outline 文本，**不会**使章纲证据失效（闸门不会因此死锁）；
- `prepareStep` 每步都会重算闸门，`approveOutline` 之后能拿到刷新后的 version；
- 闸门拦截若改为抛错会让「模型先问两次」终止回合，因此改为返回带错误码的工具结果。

## 3. 代码评审（实现后）—— 结论：可合并（无阻塞）

### 3.1 非阻塞建议与处理

| 严重度 | 问题 | 处理 |
| --- | --- | --- |
| 中 | 闸门未生效（叙事卡未就绪等）时，本地弱模型既无闸门指令也无 `nextStepDirective`，失去确定性指令 | 已改：`nextStepDirective` 增加 `gateActive` 入参；写作子任务在闸门未生效时指示 `checkChapterNarrative` 并带精确 `chapterId`；闸门生效时仍返回 `null` |
| 中 | 执行层拦截结果被当成真实失败（`unresolvedToolFailures` 会把已成功抽卡的回合判为失败） | 已改：`unresolvedToolFailures` 跳过 `WRITING_DRAW_REQUIRED`；该码加入 `INTERNAL_TOOL_ERROR_CODES`；拦截结果加 `internal: true` |
| 低 | `storyStepContext` 与动作说明通用段仍写「完成实际写入后 completeStoryTask」 | 未改：由闸门的工具过滤兜住；改写会牵动既有提示词断言，记为已知小瑕疵 |
| 低 | `hasActionReceipt` 中 writing 的旧分支成为死代码 | 已清理（`expected` 三元与不可达分支） |
| 低 | 选稿阶段边界：作者已在面板采用候选时仍强制再问选稿 | 已改：本批候选已无待选项（无 `ready`/`needs_review`）时放行 |
| 低 | 每次工具执行新增一次 `chatTurn` 读取、每步重算闸门 | 接受（开销可控） |
| 低 | E2E 首轮工具集断言偏弱 | 已收紧为 `deepEqual(["drawChapterCandidates"])` |

### 3.2 评审独立复现的事实

- Node v24.18.0 下：WD 单元 6/6、`ai-markdown-rich-prompts` 6/6（含 compact ≤2200 预算）、集成 9/9、`tsc --noEmit` 无输出、真实路由 E2E 通过；
- E2E 实测：首轮下发工具恰为 `["drawChapterCandidates"]`，第二步为读工具 + `askUserQuestion`；审计顺序为抽卡 → 选稿问答；3 份候选均有正文；交互带 `drawRedraw`；章节正文为空；
- 本机默认 shell 的 Node 为 v20.20.2，不满足 `engines: >=24 <25`，直接跑会因 `Promise.withResolvers` 失败——属运行环境问题，非本次改动缺陷（执行命令须用 Node 24）。
