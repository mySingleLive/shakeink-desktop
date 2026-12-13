# 632 对话面板去除「创作进度」提示栏 测试用例 · 独立复核（第 1 轮）

日期：2026-12-11。复核方：独立只读子代理（verifier），仓库文件零改动（临时沙盒已清理）。复核对象：`docs/632-chat-workflow-bar-removal-test-cases.md`（修订前）。

## 结论

需修订：核心断言全部经实跑验证成立，但 3 处表述必须修订后才可执行 / 可审计。

## 逐条核对

| 核对项 | 证据 | 结论 |
| --- | --- | --- |
| CW-01 / 02 / 03 | `ChatPanel.tsx:99` import、`:1850` JSX；沙盒删除这两行后 CW-01 由失败转通过。`StoryWorkflowPanel.tsx:23` `export function StoryWorkflowBar`（`:25` 空 id 返回 null、`:27` aria-label）。`SidebarTree.tsx:2231` label、`:2235` `openSimpleTab("story-workflow", novel, "创作进度")` | 断言成立 |
| CW-05 | 与 `tests/unit/pane-window-drag.test.ts:30/31/39` 一致；基线 2/2 通过；沙盒删除第 30 行后 2/2 通过；改动后若不删第 30 行则 DRAG-01 失败（`indexOf = -1`） | 描述正确，第 30 行必删 |
| CW-04a / 04b | 夹具 `:25` import、`:99` 挂载真实 ChatPanel、`:87-94` 作品路由、`:90` story-workflow 返回 `{workflow:null}`，`unexpected` 为空；`ChatPanel.tsx:929→955→1850` 传参成立；改动前 `count=1`（断言失败）、改动后 `count=0`（通过），欢迎页仍在。CW-04b：`use-agent-chat.ts:331` `setActiveNovelId` 使 `conversationNovelId` 生效，最小消息 `{ id, role: "ASSISTANT", content }` 足够（`:161-188`）。选择器与真实 DOM 一致（`StoryWorkflowPanel.tsx:27` 的 aria-label；`ChatPanel.tsx:1804` 根 className `chatpane`、`:1806` 标题栏） | 可执行且为有效回归 |
| 遗漏 | `tests/` 全目录仅 `pane-window-drag.test.ts:30` 引用 `<StoryWorkflowBar`；其余解析 ChatPanel 的用例按 class / tag 定位，不依赖该行 | 无遗漏 |
| CW-07 | `npx tsc --noEmit` 已有 2 处既有错误：`src/lib/sop/runner.ts:642`（TS2353 / TS18004，来自他人未提交改动） | 须钉基线 |
| 范围 | 整体在范围内；「不执行」段与 AGENTS.md「全量用例 / 真实目标系统验证」冲突 | 须改写 |

## 必须修订（已采纳）

1. M1（CW-06）：改为可判定条件——`tests/` 下除 `pane-window-drag.test.ts:39` 的 `doesNotMatch` 正则外，不出现 `<StoryWorkflowBar` 文本。
2. M2（CW-07）：补记基线 = 2 处 `src/lib/sop/runner.ts:642` 既有错误，期望写「本次不新增」。
3. M3（不执行段）：改为「本文档只列定向用例；全量单元 / 集成与浏览器用例、真实目标系统验证仍按 AGENTS.md 执行」，并注明 `chat-empty-state.test.ts` 全量运行有 6 条既有失败（CM-39、DT-50/53、DT-54/55、DT-55、DT-56、DT-51/59，`.we-dialog`「打开」超时），改动前后一致、与本改动无关。

## 建议（已采纳 S1 / S3，S2 未采纳）

- S1：CW-04a / 04b 增加断言「对话面板不再发起 `GET /api/novels/{id}/story-workflow`」（复核方实测改前有、改后为空），覆盖方案 §2 的请求 / 轮询副作用。
- S2：补浏览器用例验证侧栏「创作进度」仍能打开 story-workflow tab——本轮未采纳，侧栏入口由 CW-03 源码级锁定，且不在本次改动面内。
- S3：CW-04b 写明最小消息字段与 `role: "ASSISTANT"`。
