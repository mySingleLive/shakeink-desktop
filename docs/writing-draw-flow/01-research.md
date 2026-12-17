# 调研：选了「正文抽卡」，参谋却先直写正文并反问下一步

日期：2026-12-18
状态：调研完成，结论均附源码位置与用户截图证据

## 1. 问题现象（用户截图）

作者在任务菜单回答「正文抽卡（卷一 · 废砚 · 从《第01章 铜秤称过的孩子》开始）」后，同一回合里：

- 参谋依次「读取卷章投影 / 准备创作工具 / 读取大纲 / 读取创作进度」；
- 然后调用的是**「生成章节正文」**（写手直写），只产出**一份**候选稿（3005 字，比本章 3000 字上限多 5 字）；
- 接着弹出问答面板反问作者「请在正文面板的候选稿里看全文，然后选怎么走」。

即：作者明确选了「正文抽卡」，参谋既没有抽卡（默认 3 份候选），也没有立刻执行，而是**先直写、再反问下一步**。

## 2. 链路核对：任务菜单产出什么

1. 菜单项由 `src/lib/story-navigation.ts:129-143` 生成：`writingReady ? "正文抽卡" : "准备正文抽卡"`，对应 `task: "writing"` / `"prepare-writing"`；
2. 作者回答后 `consumeStoryTask`（`src/lib/services/story-task.ts:197-207`）对 `writing`：校验章纲产物、**记录作者对本章大纲的正式认可**，并写入 `policy:<chapterKey>`（字数授权）；
3. 回合动作落库为 `{ kind: "storyTask", task: "writing", targetKey: "chapter-outline:<id>", wordCount }`，随后由 `chatActionNote(action)` 注入系统提示、`actionToolHints(action)` 预装工具、`hasActionReceipt(action, …)` 判定任务是否完成。

## 3. 根因：`writing` 任务的三处口径仍指向「直写」，与菜单文案和系统提示矛盾

| 位置 | 现状 | 问题 |
| --- | --- | --- |
| `src/lib/services/chat-action.ts:45` | 「writing只写targetKey所指章节，字数以wordCount为准，**先 approveOutline 再 generateChapterContent**」 | 动作说明直接指定直写工具，**完全没有提抽卡** |
| `src/lib/story-task.ts:86` | `STORY_TASK_TOOL_HINTS.writing = ["getOutline","approveOutline","generateChapterContent","requestContentApproval"]` | 工具预装里**没有** `checkChapterNarrative` / `drawChapterCandidates` / `getChapterCandidates` |
| `src/lib/services/chat-action.ts:143-144` | `writing` 的兜底回执 = 任意写工具回执且 `storyFocus.key === chapter-content:<id>` | `generateChapterContent` 的回执同样满足，**直写也被判为「任务已完成」** |
| `src/lib/ai/next-step-directive.ts:61-63` | 写作环节指令 `generateStoryChapters`（批量） | 与单章抽卡任务冲突（仅精简档生效） |

与此同时，系统提示与流程提示都要求抽卡：`src/lib/prompts/story-workflow.ts:13`（「单章正文（抽卡）… 立即 approveOutline 并直接用最新 version 执行 drawChapterCandidates… 中间不再询问」）与 `chat-system.ts` 三点十；
`hasActionReceipt` 也专门写了 `writing` + `drawChapterCandidates` 的回执分支（`chat-action.ts:133-137`）——**设计意图是抽卡，但动作说明、工具预装与回执兜底没跟上**。

## 4. 为什么表现为「来回问下一步」

- 模型按动作说明走直写 → 单份候选 → 字数超限 → 需要作者决定，于是用 `askUserQuestion` 反问；
- `stopForInteraction`（`src/lib/chat-parts.ts:34-37`）规定**成功的问答工具立即结束本轮**，因此一旦模型在抽卡前先问，回合就会停在「等待作者回答」；
- 作者回答后新回合若仍按同一口径执行，就会再次出现「问 → 答 → 再问」。

## 5. 影响面

所有从任务菜单选择「正文抽卡」的回合（云端与本地模型同样），包括首章与后续章。

## 6. 排除项

- 不是模型配置问题（上一轮 `docs/chapter-draw-model-resolve` 已修复并验证）；
- 不是抽卡服务本身的问题：`drawChapterCandidates` 与候选链路工作正常（上一轮 E2E 已验证）；
- 不是作者认可边界问题：`consumeStoryTask` 已为 `writing` 记录本章大纲认可与字数授权。

## 7. 修复方向

1. **口径统一**：`writing` 任务在动作说明、工具预装、回执判定三处都改为「正文抽卡」；
2. **确定性闸门**：目标章已可抽卡（叙事卡 ready + 章纲证据通过）且本回合尚未尝试抽卡时，**禁止**先问下一步 / 收尾 / 改用直写工具，并把本轮唯一动作明确为 `drawChapterCandidates`；
3. 保留既有边界：叙事卡不足时仍可补卡、提案、请作者采用；抽卡成功后仍按选稿纪律请作者选稿。

详见 `02-technical-plan.md`。
