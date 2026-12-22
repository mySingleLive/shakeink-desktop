# 678　关系图谱单击查看详情

用户反馈点击人物头像或关系标签时未弹出对应窗口。依据[原人物关系交互](667-character-panel-research.md)和[画布方案 A](676-relationship-canvas-plan.md)，修正 676 的二次点击行为。

## 技术方案

复用图谱现有的详情入口。头像传入对应人物，中心头像传入当前角色，标签同时传入所在行。由 Relationships 的 show 统一保存焦点、选中连线并显示对应的详情弹窗。保留悬浮摘要、线段单击固定、底栏重新查看、拖动阈值、翻页和 Esc 处理。无需修改作品、同步、聊天或保存协议。

## 验收用例

1. 普通、只读窄栏和展开图谱单击人物头像，出现「人物详情」并显示对应角色。中心人物、切页后的人物和键盘操作可用。
2. 单击单向或双向关系标签，出现「关系详情」并定位相应记录。验证编辑、关系列表定位、同步中操作与手动发送路径。
3. 拖动画布时即使从头像或标签按下也不打开窗口。悬停仍显示摘要，线段固定后可用底栏查看详情。按 Esc 先关闭弹窗，保留原画布、选中和动效。
4. 在旧构建上复现，修复后跑受影响的完整浏览器套件、单元与集成测试、类型检查、构建，并用隔离 Electron 和合成作品实测。

## 结果

2026-12-22，方案、用例、实现分别经独立审核。旧版在普通、只读和展开画布的 3 项 Chromium 用例均缺少预期详情弹窗。隔离 Electron 也在 85 人的第二页复现了头像单击无窗口。

- [人物详情](678-relationship-details-evidence/person-detail.png)　新版点头像直接显示该关联人物的简介与双方关系。Esc 关闭后保留翻页位置、选中和动效。
- [关系详情](678-relationship-details-evidence/record-detail.png)　新版点关系标签直接打开并定位对应关系，编辑可用。在合成的同一人 6 条关系中，翻至第二页点击「搭档」只选中了该记录。
- 关系图谱及人物关系 Chromium 用例 11/11、关系同步和发送等 Chromium 用例 45/45，专项单元与集成测试 133/133，TypeScript 与 Next.js 静态生产构建通过。只改动渲染端交互，桌面主进程使用已构建版本。
- 三组隔离 Electron 均通过。画布验收覆盖展开、分页、点击和关闭。角色面板验收覆盖普通图谱、双向编辑及列表定位。按 677 的手动修改规则，修正了旧脚本中撤销后仍保留手动名称的断言，核对重启后恢复初始「同窗」。手动发送验收使用受控模型回复，单击「旧友」后直接编辑，核对分析和提交工具的真实回执。
- 在 macOS 隔离 Electron 验证。未操作日常作品，未使用外部模型。未进行 Windows 实机或安装包验证。全仓其他模块本轮未重跑，[上轮记录](677-relationship-save-verification.md)保留 16 项失败。

## 复跑

```sh
node --import tsx --test --test-concurrency=1 tests/browser/character-graph-interaction.test.ts tests/browser/character-graph-names.test.ts tests/browser/character-relations.test.ts
node --import tsx --test --test-concurrency=1 tests/browser/relationship-*.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/conversation-chat-lifecycle.test.ts tests/unit/relationship-*.test.ts tests/unit/character-*.test.ts tests/integration/character-{relations,writing}.test.ts tests/integration/relationship-commit.test.ts tests/unit/desktop-draft*.test.ts tests/unit/*save-coordinator*.test.ts
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node node_modules/typescript/bin/tsc --noEmit
node scripts/verify-relationship-canvas.mjs --details
node scripts/verify-character-panel.mjs --temporary-evidence
node scripts/verify-relationship-labels.mjs --manual --fixture-chat --temporary-evidence
```
