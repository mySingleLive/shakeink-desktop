# 632 对话面板去除「创作进度」提示栏 · 独立 code review

日期：2026-12-11。复核方：独立只读子代理（verifier），未修改仓库文件（临时复刻已清理）。审查范围：`src/components/layout/ChatPanel.tsx`、`tests/unit/chat-workflow-bar-removal.test.ts`、`tests/unit/pane-window-drag.test.ts`、`tests/browser/chat-empty-state.test.ts`（新增 CW-04a / CW-04b）、`docs/reuse-manifest.json`、`docs/632-*.md`。

## 结论

代码本体通过；台账 2 项待补（已在本轮补齐）。

## 逐项审查结果

| 审查项 | 证据 | 结论 |
| --- | --- | --- |
| ChatPanel 改动干净 | `git diff --stat` 为 `2 --`：仅删 import（原 `:99`）与 JSX（原 `:1850`）。`conversationNovelId`（`:940/954/956/962`）、`heroNovelId`（`:954/956/1100/2035`）、`isGenerating`（`:922` 起 20 余处）仍被使用；`:1849-1854` 提示条链完整，条件渲染未破坏 | 合格 |
| 无遗漏渲染路径 | 全仓 grep `StoryWorkflowBar` 仅命中定义 `src/components/content/StoryWorkflowPanel.tsx:23` 与测试 / 文档；`desktop/` 无引用；侧栏 `SidebarTree.tsx:2231-2235` 与内容区 `registry.tsx:52` 不变 | 合格 |
| 新增用例可证伪 | 用 `git clone --shared` 复刻含该栏的 HEAD 并拷入新用例：CW-04a / CW-04b 均失败（`actual: 1, expected: 0`）；当前工作区同命令 2/2 通过。`[aria-label="查看创作进度"]` 为组件真实属性（`StoryWorkflowPanel.tsx:27`），并附「不再发 `GET /api/novels/fixture-work/story-workflow`」断言锁住副作用 | 合格 |
| pane-window-drag 未削弱保证 | 原第 30 行意图是「标题在工作流栏之前」，该对象已不存在；保留的第 31 行仍锁「标题在恢复 / 创建提示之前」，加上首子元素 + `desktop-drag` + `h-11`，对现存结构等价；DRAG-04 的 `doesNotMatch` 仍成立。解析 ChatPanel 的 5 个单测文件 27/27 通过 | 合格 |
| reuse-manifest 正确 | `currentSha256` 与实测 `shasum -a 256 src/components/layout/ChatPanel.tsx` 完全一致；写法与仓库既有 `adapted-desktop-boundary` 条目一致 | 合格 |
| 越界与台账 | 无越界；`docs/migration-map.json` 无需更新。`docs/requirements-traceability.json` 顶层对象 `chatWorkflowBarRemoval632` 与 `docs/implementation-boundaries.md` 的用户指令锚点当时缺失 | 需修订（已补） |

## 必须修订项（已处理）

1. M1：补 `docs/requirements-traceability.json` 顶层对象 `chatWorkflowBarRemoval632`——已写入。
2. M2：`docs/implementation-boundaries.md` 缺本轮用户指令锚点——已新增 `USER-2026-12-11-CHAT-WORKFLOW-BAR-REMOVAL` 块。

## 建议项

- S1（已采纳）：CW-06 由人工 grep 改为自动化守卫，写入 `tests/unit/chat-workflow-bar-removal.test.ts`（运行时拼接 needle，避免自匹配）。
- S2（已采纳）：在 CW-04a 中注明 `.chatpane > :first-child` 只证明标题仍为首行，去除证据由 aria-label 计数与请求计数承担。
- S3（已采纳）：本文件即 code review 记录。

## 未验证限制

- 全量 `tests/unit/*.test.ts` 在审查结束时仍在运行，审查方只验证了与 ChatPanel 相关的 27 条；全量结果见 `docs/632-chat-workflow-bar-removal-verification.md`。
- 真实 Electron 未执行（方案已声明不在本轮范围）。
