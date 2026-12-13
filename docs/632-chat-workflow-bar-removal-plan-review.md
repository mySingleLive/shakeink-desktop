# 632 对话面板去除「创作进度」提示栏 技术方案 · 独立复核（第 1 轮）

日期：2026-12-11。复核方：独立只读子代理（verifier），未修改任何文件。复核对象：`docs/632-chat-workflow-bar-removal-plan.md`（修订前）。

## 结论

需修订（方案整体准确，1 项必须修订）。复核方已跑基线 `tests/unit/pane-window-drag.test.ts`（全通过），并以删除后的源码复算全部断言。

## 逐条核对

| 核对项 | 证据 | 结论 |
| --- | --- | --- |
| 现状描述 | `ChatPanel.tsx:99` import、`:1850` JSX 无条件渲染，夹在标题栏与恢复 / 存储 / 建书 / 加载错提示（`1851-1854`）之间 | 准确 |
| 组件行为 | `StoryWorkflowPanel.tsx:14-17`（queryKey `story-workflow`、`refetchInterval 2500`）、`:25` 空 id 返回 null | 准确 |
| 样式无高度依赖 | `chat-empty-dock.css` 仅输入 / 欢迎区；`globals.css:302-317` 仅变量；`desktop.css:187-191` 仅 app-region | 成立 |
| 其余入口 | `SidebarTree.tsx:2228-2237`、`use-agent-chat.ts:620,628-629`、`story-focus.ts:16-17` | 存在且不受影响（方案行号写 2228-2236，应改为 2228-2237） |
| 测试判断 | 删除后 `indexOf("<StoryWorkflowBar") = -1`，第 30 行断言必失败；第 39 行 `doesNotMatch` 仍成立；全仓仅这 2 处引用该组件，无用例断言「查看创作进度」「从灵感到整部小说」，无兄弟序号假设 | 判断正确 |
| CW-01~03 覆盖度 | stub `StoryWorkflowPanel` 的 fixture 未导出该组件，但均不打包真实 ChatPanel → 不受影响；三条仅源码字符串断言 | 不足以覆盖用户可见要求 |
| 遗漏文件 | 仓库无 eslint 配置；`tsconfig.json` 无 `noUnusedLocals`；`isGenerating` / `heroNovelId` 仍被使用（`955,2037`）；manifest 惯例见 `reuse-manifest.json:1210-1222`；traceability 参照 `:2290` | 无遗漏 |
| 越界 | 无 | 通过 |

## 必须修订

1. §3.2 须补一条真实渲染用例：`tests/browser/chat-empty-state.test.ts:25` 已挂载真实 ChatPanel，应断言对话面板内不存在 `aria-label="查看创作进度"` 的元素且标题栏仍为首行。否则用户可见要求仅由字符串断言覆盖，§4「浏览器用例（若可用）」没有落点。

## 建议（已采纳）

- §3.2 拟改写的第 30 行断言与既有第 31 行完全重复（均为 drag < recovery）→ 直接删除第 30 行，并把测试名中的 workflow 字样去掉。
- manifest `reason` 注明依据 2026-12-11 用户指令；§2 的 SidebarTree 行号改为 2228-2237。

## 本轮处理

方案已按必须修订项与建议修订：新增 CW-04（空态关联作品 + 有消息会话两种真实渲染情形）、改为删除 `pane-window-drag.test.ts` 第 30 行、修正行号与台账说明。
