# 629 · 技术方案独立审核（第 1 轮）

日期：2026-12-11。审核人：独立子代理（只读核对源码）。对象：`docs/629-revise-current-version-plan.md` 第 1 版。结论：3 个阻断、6 个主要问题，需修订后进入用例阶段。修订落实见方案第 2 版 §7。

## 阻断
- **B1** 桌面端 Esc 到不了组件 `onKeyDown`。Escape 有三个 global 绑定：`ai.stop`、`worldline.escape`、`selectionAi.escape`。三者都不可用时，`shortcut-dispatch.ts:45` 返回 blocked，`DesktopCommandController.tsx:148` 随后在捕获阶段 `preventDefault` 和 `stopImmediatePropagation`。面板现有的 Esc 关闭在桌面端同样无效。→ 新增 global 命令，照 `selection-ai-escape.ts` 实现。
- **B2** `services/story-task.ts:216` 的 `targetKeys.length > 1` 对所有任务生效，多对象 revise 仍会返回 400。
- **B3** 默认全选与回执冲突：`chat-action.ts:104` 要求每个对象都有写入回执，用户只评论一项时 AI 要么乱改，要么无法收尾；`story-task.ts:59` 还会让未改的对象从下一轮面板里消失。

## 主要
- **M1** 多对象时 AI 只拿到第一个对象的上下文：`story-workflow.ts:495` 的 `storyStepContext`、`planning-adjustment.ts:61` 的 `focusKeys` 都只取 `targetKey`。
- **M2** 输入历史无法与主输入框同源：`ComposerHistory` 与 `messages` 都在 ChatPanel 本地，用户消息是包装文本，`remember` 只在 `handleSend` 里调用。
- **M3** 失败路径描述不符：`sendText` 无模型时静默 return；409 在 `use-agent-chat.ts:693` 内部捕获，显示在对话流；发送期间面板卸载，组件自管的展开状态会丢。
- **M4** `ai.send` 不可用时 Enter 落到原生换行（`DesktopCommandController.tsx:139`）。
- **M5** `@` 检测在 `ChatPanel.tsx:217` 与 `SelectionRequestBox.tsx:28` 各有一份私有副本；ChatPanel 还有 `mentionDismissedRef` 语义；`novelId` 为空时应禁用 @。
- **M6** `ComposerChipHoverCard` 的 effect 依赖是稳定的 ref，在收起态挂载会失效，应只在展开分支内渲染。

## 次要
- 长度：`send` 对整条消息 `.slice(0, 4000)`；芯片标识也计入字数；判空要用 `meaningfulRequirements`。
- 桌面端占位符要同步 `data-desktop-empty`。
- `composerBindingHint` 输出「发送」，需要动词参数。
- `ai.clear` 用「全选后 delete」写法，保留撤销。
- 点击外部收起：子菜单 `data-slot` 是 `dropdown-menu-sub-content`；悬停卡不是 portal。
- Esc 的焦点：焦点在标签或「＋」上时 Esc 也应先收起，并把焦点还给入口。
- 无障碍：收起态用原生 button 加 `aria-expanded`；标签用 `aria-pressed`；错误行用 `aria-describedby`。
- `composer.focus`（Cmd+L）在面板打开时无效。
- 正文版本被排除，需要写明。
- 消息前缀文案需要统一。

## 合规
- 浏览器层依赖模拟的 bootstrap，台账不得标为真实通过。Esc 与快捷键的结论以真实 Electron（`sendInputEvent` 或 CDP 按键）结果为准。
