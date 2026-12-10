# 629 · 测试用例独立审核（第 1 轮）

日期：2026-12-11。审核对象：`docs/629-revise-current-version-test-cases.md` 第 1 版。审核人：独立子代理，只读。审核期间临时建过 `.rv629-tmp.ts` 用来核对冲突，已删除。

结论：2 个阻断、11 个主要问题、9 个次要问题。落实情况见用例第 2 版 §6。

## 阻断

- **B1 消息格式与长度上限**：面板 `send` 会把消息包装为 `【回答问题】「…」接下来做什么？\n我的回答：…`，再 `.slice(0, 4000)`（`StoryTaskNavigationPanel.tsx:62`）。RB-19、RB-22、RE-03 写的消息格式和长度上限都不对。
- **B2 Escape 冲突检查不全**：实测 Escape 在 `ai.stop` 上的冲突是 `[md.selectionCancel, ai.stop, input.cancel]`，新命令会和后两条重叠。用例没有覆盖焦点在子页面 MarkdownEditor 或输入框时按 Esc 的情况。

## 主要

- **M1** 失败路径没有用例。`send` 会吞掉异常，修改框拿不到提交结果。
- **M2** 缺少反向断言：界面上不应出现「不会认可当前版」。
- **M3** 草稿恢复时过滤失效 key、过滤后回到全选，没有用例。
- **M4** 缺少输入法组合输入的用例。
- **M5** 点击外部收起的边界情况不全：ModelPicker 弹层、悬停卡、菜单打开时点外部、Esc 关闭子菜单。
- **M6** 焦点在面板外时按 Esc、busy 时按 Esc，都没有用例。
- **M7** RB-34 写成了条件用例，应明确归到 Electron 层。
- **M8** RI-09 需要真实执行上下文；缺少「范围外对象」和「规划类修改」两种情况。
- **M9** RU-09 移动函数后没有原实现可比，期望值应固定写死。
- **M10** 缺少用例到台账的映射。
- **M11** RE-03 的判定靠主观，且没有覆盖多对象。

## 次要

- RU-06 改用 `verify-command-catalogs.mjs`，并同时跑 `release-optimization.test.ts:77`。
- RU-05 断言的冲突提示原文是「快捷键与其他命令冲突」；win32 用 `Ctrl+L`。
- RI-01 要断言 `targetKey` 与 `sourceKey`。
- RI-11 补充 improve 多对象的情况。
- 浏览器夹具要列出各 targets 的 kind 和 title，并打包 monaco worker。
- 补充回归用例：
  - 目录表单仍为单选；
  - 主输入框被写入包装文本；
  - worldline 的 Esc 用例。
- 补充剪切；拖入在 Electron 层从真实侧栏拖。
- 补充历史隔离、混合 targets 和已认可状态。
- 按键用 CDP 和 `sendInputEvent`，测试根放在 `~/shakeink-test-roots/revise-629`，用 xargs 并检查测试数大于 0，与 HEAD 按测试名比对。
