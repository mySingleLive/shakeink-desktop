# 632 对话面板去除「创作进度」提示栏 技术方案

日期：2026-12-11。状态：已按第一轮独立复核修订（复核记录 `docs/632-chat-workflow-bar-removal-plan-review.md`）。来源：用户 2026-12-11 指令「去掉 [新对话] 页面顶部的 [创作进度] 提示栏」，同轮范围确认为「对话面板内全部去掉」（组件保留、不再调用；侧栏「创作进度」入口不受影响）。

## 1. 范围

1. 对话面板不再渲染「创作进度」提示栏：新对话空态与有消息的会话顶部都不显示。
2. 保留 `StoryWorkflowBar` 组件定义本身（用户选择「组件保留但不再被调用」），不删除任何业务数据、接口或面板。
3. 不改：`StoryWorkflowPanel` 面板、`StorySources` / `StoryActivityBanner` / `StoryLivePreview`、侧栏作品树「创作进度」节点、内容区 tab、创作进度查询与缓存。

## 2. 现状要点

- `src/components/layout/ChatPanel.tsx:1850` 无条件渲染 `<StoryWorkflowBar novelId={conversationNovelId ?? heroNovelId} running={isGenerating} />`，位置在标题栏（`desktop-drag`，`h-11`）之后、恢复 / 存储 / 建书提示之前；`novelId` 为空时组件自身返回 `null`（`src/components/content/StoryWorkflowPanel.tsx:25`）。
- 组件定义在 `src/components/content/StoryWorkflowPanel.tsx:23-30`：整行按钮，`aria-label="查看创作进度"`，文案为「阶段 · 状态」或「从灵感到整部小说」，有进度时附「已写 / 目标章数」，点击打开 `story-workflow` tab。
- 组件内部 `useStoryWorkflow`（`:14-17`）请求 `GET /api/novels/{id}/story-workflow`，`running` 时 2.5 秒轮询。去掉后对话面板不再发起该请求，也不再随生成轮询；内容区 `StoryWorkflowPanel` 与 `StoryReviewPanel` 仍按同一 `queryKey: ["story-workflow", novelId]` 各自查询，数据与缓存不变。
- 其余进入创作进度的入口保持不变：侧栏作品树节点（`src/components/layout/SidebarTree.tsx:2228-2237`）、聊天工具事件自动打开 tab（`src/components/chat/use-agent-chat.ts:620,629`）、`focusStoryArtifact`（`src/components/chat/story-focus.ts:17`）。
- 样式无依赖：`src/components/chat/chat-empty-dock.css` 与 `desktop.css` / `globals.css` 中没有任何按该栏高度计算的规则（`chat-empty-panel` / `chat-empty-dock` / `chat-empty-composer` / `chat-empty-context` 均只作用于输入区与欢迎区）。
- 现有静态用例 `tests/unit/pane-window-drag.test.ts:30` 断言 `desktop-drag` 出现在 `<StoryWorkflowBar` 之前；删除后 `indexOf` 返回 -1，该断言必然失败，需改写。

## 3. 改动

### 3.1 `src/components/layout/ChatPanel.tsx`

- 删除第 99 行 `import { StoryWorkflowBar } from "@/components/content/StoryWorkflowPanel"`。
- 删除第 1850 行整行 JSX `<StoryWorkflowBar ... />`。
- 其余渲染顺序、提示条、状态与样式不变。`isGenerating`（39 处引用）、`conversationNovelId`、`heroNovelId` 在别处仍有使用，不动。

### 3.2 测试

- 新增 `tests/unit/chat-workflow-bar-removal.test.ts`（源码级，纳入 `npm test`）：
  - CW-01 `ChatPanel.tsx` 中不存在 `StoryWorkflowBar` 的 import 与 JSX 引用。
  - CW-02 `StoryWorkflowPanel.tsx` 仍导出 `StoryWorkflowBar`（组件保留）。
  - CW-03 `SidebarTree.tsx` 仍保留 `story-workflow` 入口（侧栏入口不受影响）。
- 新增 CW-04（浏览器组件，真实 `ChatPanel`）：在 `tests/browser/chat-empty-state.test.ts` 追加一条用例，覆盖用户可见要求：
  - 空态且已关联作品（`f.patch({ draftNovelId: "fixture-work" })`；夹具对 `GET /api/novels/fixture-work/story-workflow` 返回 `{ workflow: null }`，见 `chat-empty-state.test.ts:90`）→ 对话面板内不存在 `aria-label="查看创作进度"` 的元素，且标题栏仍是 `.chatpane` 的第一个子元素。
  - 有消息的会话（`f.response(id, 200, { conversation: { id, novelId: "fixture-work", modelId: null, title }, messages: [一条 ASSISTANT 消息] })` 后 `f.request(id)`，沿用 `ces10Load` 的写法）→ 同样不存在该元素。
  - 两种情形在删除前都会渲染该栏（`novelId` 非空），因此是有效回归；默认空态（无关联作品）删除前后都不渲染，不作为断言依据。
- 修改 `tests/unit/pane-window-drag.test.ts`：删除 DRAG-01 第 30 行（与第 31 行重复的顺序断言），测试名去掉 workflow 字样；DRAG-04 的 `doesNotMatch(... StoryWorkflowBar ...)` 在字符串消失后仍成立，保持不变。

### 3.3 台账

- `docs/reuse-manifest.json`：`src/components/layout/ChatPanel.tsx` 条目改为 `status: "adapted-desktop-boundary"`，补 `currentSha256` 与 `reason`（引用本方案）；只改该条目，保留工作区中他人未提交的修改。
- `docs/requirements-traceability.json`：新增顶层对象 `chatWorkflowBarRemoval632`，只记录实际执行结果。

## 4. 风险与不做

- 视觉：新对话页与有消息会话顶部各少一行；标题栏高度、其余提示条位置与输入区不变。
- 不做：真实 Electron 原生验收不在本轮执行范围（本改动不涉及原生窗口、菜单、IPC）；只做源码级用例、类型检查与真实 React 组件的浏览器用例（CW-04，需 playwright chromium 可用）。
- 不做：不改动任何业务数据与创作进度接口，不删除 `StoryWorkflowBar`。
