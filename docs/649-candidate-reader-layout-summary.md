# 候选稿页面改用正文页同款布局 · 总结（649）

## 1 交付物

| 阶段 | 产物 |
| --- | --- |
| 调研 | `docs/649-candidate-reader-layout-research.md`（含 §8 独立核对回填、§9 八轮审核修订记录） |
| UI 设计稿 | `design/candidate-reader-layout/index.html`（v8）+ `design/candidate-reader-layout/preview/` 渲染截图 |
| 技术方案 | `docs/649-candidate-reader-layout-plan.md`（v6）+ 四份独立审核 `-plan-review*.md` |
| 测试用例 | `docs/649-candidate-reader-layout-test-cases.md`（v4）+ 三份独立审核 `-test-cases-review*.md` |
| 实现 | `CandidatePanel.tsx`、`candidate-draw-settings.tsx`、`ChapterReader.tsx`、`candidate-improve.ts`、`card-select-actions.ts`、`chat-system.ts`、`tools.ts`、`desktop.css` |
| 测试 | `tests/unit/candidate-improve.test.ts`（新增）、`tests/browser/candidate-reader-layout.test.ts`（新增）、`tests/browser/chapter-reader.test.ts`（CR611-59 / CR611-75 更新） |
| 代码审核 | `docs/649-candidate-reader-layout-code-review.md`（PASS） |
| 验证记录 | `docs/649-candidate-reader-layout-verification.md` + `docs/evidence/candidate-reader-layout/` |
| 台账 | `docs/implementation-boundaries.md`（USER-2026-12-18-CANDIDATE-READER-LAYOUT）、`docs/requirements-traceability.json`（`candidateReaderLayoutRevision`） |

## 2 实现要点

- **顶栏与正文页同构**：面包屑 + 候选稿 / 变体 / 状态三项平铺文字（与右侧次要文本同色同样式）+ 次要文本 + 右侧候选操作；底部操作条取消；硬检查警告与采用失败提示移到顶栏下横幅区。
- **阅读排版**：复用同一 `MarkdownEditor`（只读「预览 + 评审」），接入 `reader`；章首为候选维度三个分色标签（后两者与对话侧抽卡卡片一致），结尾「候选稿完」；阅读设置与正文共用同一 store。
- **改进浮层**：锚在「以此为基础改进…」按钮下方（420px / 16px / 5 行 14px / default 按钮）；主按钮「生成 N 张新候选」悬浮弹出抽卡设置浮层（248px，数量 1–5、字数范围、重置、「生成新候选」），设置记忆与对话侧共用。
- **发送口径**：`candidateImproveSend` 四态——有合法记忆始终附字数句；无记忆且未改动预填不覆盖（按本章规划档）；无记忆已改动才覆盖；预填无效且无记忆不覆盖并显示说明行。`improveMessage` 增加可选 `settings`，其余 11 处调用点零影响；提示词与工具描述同步底稿改进的数量 / 字数口径。
- **顺带修复**：`useReaderPageZoom` 改为模块级单例 + 引用计数，消除「多个阅读器同时挂载时一次 Ctrl+滚轮缩放两次」的缺陷（此前多个正文 tab 同时打开即存在）。

## 3 验证结果（详见验证记录）

- 类型检查通过；新增单元 11 / 11；新增浏览器 31 / 31；阅读器回归 45 / 45；受影响浏览器回归 105 / 105。
- 真实 Electron（构建后启动）核对候选稿页面：顶栏、章首标签、结尾、改进浮层、抽卡设置浮层、阅读设置共用，全部与设计稿 v8 一致（截图留证）。
- 全量 `npm test` 的失败项已用 HEAD 快照对照确认与本次改动无关（详见验证记录 §3）。

## 4 与批准范围的说明

- Q1–Q10 按设计稿推荐项执行；Q9 默认字数范围按设计稿原推荐（候选当前档位、零新增读取），说明文案保持设计稿原文。
- 方案曾把备选方案（读取本章规划档）写成「按推荐项执行」，经独立复审指出后回退；台账与设计稿 Q9 措辞同步。
- 本条覆盖 docs/630「候选稿保持原样」、docs/611「阅读器为 chapter-content 专用」、docs/612「框选 AI 仅作品正文」的相应范围（同一要求以后者为准）。

## 5 未执行 / 后续

- 真实模型发送未在真机执行（避免消耗额度）；全量 `tests/browser` 未完整跑完；已丢弃 / 换用 / 空稿候选未在真机逐项复现；Windows 真机未验证。
- 后续可选：把抽卡设置预填值改为读取本章规划档（候选详情接口附加 `chapterWordRange`），或把浮层说明改为「默认取本稿当前字数档」，以消除覆盖批次下预填值与生效值的出入。
