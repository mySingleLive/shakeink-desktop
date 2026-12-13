# 632 对话面板去除「创作进度」提示栏 · 测试用例（修订 1）

依据：`docs/632-chat-workflow-bar-removal-plan.md`（已按独立复核修订）。编号 CW-xx。层级：U = 单元 / 源码级（`npm test`），B = 浏览器组件（`tests/browser`，真实 React 组件 + 受控夹具）。本改动不涉及真实 Electron（E）。复核记录见 `docs/632-chat-workflow-bar-removal-test-cases-review.md`。

## A. 源码级（U）· 新增 `tests/unit/chat-workflow-bar-removal.test.ts`

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| CW-01 | 读取 `src/components/layout/ChatPanel.tsx` 全文 | 全文不含 `StoryWorkflowBar`：无 import 声明、无 JSX 元素引用（改动前必然失败） |
| CW-02 | 读取 `src/components/content/StoryWorkflowPanel.tsx` | 仍存在 `export function StoryWorkflowBar`（组件按用户选择保留） |
| CW-03 | 读取 `src/components/layout/SidebarTree.tsx` | 仍含 `openSimpleTab("story-workflow"` 与「创作进度」标签（侧栏入口不受影响） |

## B. 现有用例回归（U）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| CW-05 | `tests/unit/pane-window-drag.test.ts` | 删除第 30 行后 DRAG-01 仍通过：标题栏是面板首个非空子元素且含 `desktop-drag` / `h-11`，`desktop-drag` 出现在 `recoveryStatus !== "ready"` 之前；DRAG-04 不变且通过 |
| CW-06 | `tests/` 全目录静态检查 | 除 `pane-window-drag.test.ts:39` 的 `doesNotMatch` 正则外，`tests/` 下不出现 `<StoryWorkflowBar` 文本 |

## C. 浏览器组件（B）· `tests/browser/chat-empty-state.test.ts` 追加

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| CW-04a | 空态且已关联作品：`f.patch({ draftNovelId: "fixture-work" })`（夹具 `GET /api/novels/fixture-work/story-workflow` 返回 `{ workflow: null }`） | 欢迎页可见；`page.locator('[aria-label="查看创作进度"]').count() === 0`；`.chatpane > :first-child` 含 `desktop-drag`；`f.calls` 中没有 `GET /api/novels/fixture-work/story-workflow`；无 pageerror；`f.unexpected` 为空 |
| CW-04b | 有消息的会话：`f.response(id, 200, { conversation: { id, novelId: "fixture-work", modelId: null, title }, messages: [{ id, role: "ASSISTANT", content, toolCalls: [], interaction: null, parts: null }] })` 后 `f.request(id)` | 消息可见；`count() === 0`；标题栏仍为首行；同样无该 story-workflow 请求 |

删除前 CW-04a / CW-04b 都会渲染该按钮并发起该请求（`novelId` 非空），删除后必须为 0 / 无请求，因此是有效回归；默认空态（无关联作品）删除前后都不渲染，不作为断言依据。

## D. 类型检查

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| CW-07 | `npx tsc --noEmit` | 本次不新增错误。基线：改动前已有 2 处既有错误（`src/lib/sop/runner.ts:642`，TS2353 / TS18004，来自工作区中他人未提交改动） |

## 执行范围

- 本文档只列本任务定向用例；全量单元 / 集成与浏览器用例、真实目标系统验证仍按 AGENTS.md 执行。
- 已知既有失败：`tests/browser/chat-empty-state.test.ts` 全量运行有 6 条与本改动无关的失败（CM-39、DT-50/53、DT-54/55、DT-55、DT-56、DT-51/59，`.we-dialog`「打开」超时），改动前后一致；CW-04 以 `--test-name-pattern` 定向运行。
