# 649 候选稿布局技术方案 · 独立审核（v1）

> 审核对象：`docs/649-candidate-reader-layout-plan.md` v1。审核者：独立子代理（verifier，只读）。
> 结论：**VERDICT: FAIL**——三处阻断项需修订，其余为建议项与行号回填。v2 已按本审核修订（AD-6 回退为待用户确认）。

## 一、阻断项

1. **AD-7 中 `improveMessage` 的接口约定不成立：缺少规划档基线**
   - 问题：AD-7 要求「字数覆盖仅在与本章规划档不同时附带」，但签名 `improveMessage(input, feedback?, settings?)` 的 `settings` 只有 `{count?, wordMin?, wordBudget?}`，函数无从得知「本章规划档」。
   - 证据：方案 v1 §AD-7；`src/lib/card-select-actions.ts:111-117`；对照 `src/lib/draw-redraw.ts` 的 `redrawInstruction(chapterTitle, defaults, settings)`。
   - 建议：签名显式带基线（`defaults`），或约定由调用方仅在「不同」时传入字数两字段，并在契约与单测中固定。
   - **v2 处理**：`settings` 增加 `defaults?: { wordMin, wordBudget }`，规则写死并补单测。

2. **AD-6 偏离已批准 Q9 推荐项，且把例外写进方案引文**
   - 问题：批准登记写明「Q1–Q10 按设计稿推荐项执行」，Q9 推荐「取候选当前档位、零新增读取」；v1 擅自改为新增服务 + 接口字段，并在页首引文追加「（Q9 见 AD-6 修订说明）」。备选方案虽已写明，但两者都改动已批准的 UI 文案，需用户确认。
   - 证据：`docs/implementation-boundaries.md` 顶部登记；设计稿 Q9；方案 v1 页首与 AD-6。
   - 建议：实现前向用户确认；确认前不得把例外写入引文，确认后同步 `implementation-boundaries.md`。
   - **v2 处理**：AD-6 回退为「待用户确认：A / B」二选一，页首不再声明偏离；已向用户提问。

3. **AD-6 默认值与抽卡校验上限（20000）冲突**
   - 问题：规划档 `wordBudget` 上限 200000、`wordRequirement` 上限 200000，而设置浮层复用 `redrawWordRangeError`（上限 20000），服务层同样拒绝 > 20000。规划档或候选档位 > 20000 时，浮层一打开即报错、主按钮禁用，「重置」回到同一非法默认，无恢复路径。
   - 证据：`src/lib/planning/domain.ts:9`、`src/lib/services/planning.ts:458-470`、`src/lib/word-requirement.ts:3,10-13`、`src/lib/draw-redraw.ts:36-41`、`src/lib/services/chapter-draw.ts:117-124`。
   - 建议：明确超限默认值的策略（裁剪 / 留空并提示 / 禁止开启），补越界单测。
   - **v2 处理**：AD-5 规定「默认值越界 → 字数输入框留空 + 校验提示 + 主按钮禁用，重置回到同一留空态」，并列入用例。

## 二、建议项

1. **`chapterWordRange` 放置位置不一致**：v1 §5 说「响应新增可选」，§4 说 `CandidateDetail`（`candidate` 对象内）加字段；路由现返回 `{ candidate: {...} }`。需明确字段层级；`planningSchema` 建议 `safeParse`，避免损坏规划导致候选详情 500。
   - **v2 处理**：改为响应**顶层** `{ candidate, chapterWordRange }`，服务端 `safeParse` 失败返回 null。
2. **嵌套浮层关闭优先级未定义**：设置浮层的 window keydown Esc 与 Base UI Popover 的 Esc 会同时触发，可能一次关掉两层；应明确「设置开时 Esc 仅关设置」，参照 `ChapterReader.tsx:160-163` 的 cancel，并列入浏览器用例。设置浮层为绝对定位无碰撞翻转，窗口较矮时可能伸出视口。
   - **v2 处理**：设置浮层改用 Base UI Popover + Portal（碰撞翻转），Esc 只关最上层，列入用例。
3. **阅读设置开关与候选 meta/footer 的关系未定**：`showWords` 关闭时章首「N 字 · 档」与结尾字数是否隐藏？v1 写 footer「始终渲染 + 字数」，却又给 `useCandidateReader` 传 `hasContent` 而不使用。
   - **v2 处理**：字数与档位文本、结尾字数均受 `showWords` 控制；footer 仅不受 `readOnly` 影响，空稿不显示。
4. **「超档」色遗漏**：设计稿 Q7 要求超档仍用 `destructive`，v1 未提。
   - **v2 处理**：AD-2 与 §1.3 补回 `text-destructive`。
5. **多 reader 共存用例遗漏**：调研 §8.1 要求覆盖「正文 tab 与候选 tab 同时打开」，v1 §6 未列。
   - **v2 处理**：列入浏览器用例。
6. **验证命令不完整**：`npm test` 只含 unit + integration；未给 `tests/browser/*` 的执行命令；`npm start` 为 `electron .`，需说明是否先 `npm run build`。
   - **v2 处理**：补浏览器用例执行命令与「`npm run build`（Node 24）后 `npm start`」。

## 三、事实核对

- **行号漂移（已回填）**：`DrawRedrawControl` 实为 `CandidateDrawCard.tsx:108-270`（v1 写 101-268）；`redrawWordRangeError` 为 `draw-redraw.ts:36-41`（写 38-42）；`improveMessage` 为 `card-select-actions.ts:111-117`（写 111-120）；`ChapterDetail` 为 `types.ts:311-321`（写 288-320，实为 `OutlineChapterNode`）。`CandidatePanel.tsx:155` 及 4 个外部调用点准确；`buildCardActions` 内另有 7 处调用（197/214/223/242/251/259/280）。
- **核对正确**：`MarkdownEditor.tsx:518,597-602`；`ChapterReader.tsx:30-57,153,280-295`；`content-candidate.ts:48-51`；`chapter.ts:40-45`；`tools.ts:1839-1849`（schema 支持 count/wordMin/wordBudget，且 `baseCandidateId` 路径透传，`tools.ts:1882-1886`、`chapter-draw.ts:120-124`）；`chat-system.ts` 为单行字符串、无运行时版本迁移引用；`chat-system-compact.ts:37` 确无对应条款；`ScoreIndicator` 默认 `absolute bottom-24 right-4 z-30`。
- **设计稿 v8 对照**：顶栏三项平铺同次要文本、章首分色标签、候选稿完、取消底栏、改进浮层（420 / 16 / 5 行 14px / default）、设置浮层（248 / 120ms / 250ms / 钉住 / 重置 / 生成新候选）、评分锚点、只读两档、≤640 隐藏次要文本——v1 逐条一致。**设计稿规格表「样式同顶栏」是 v8 后的陈旧措辞**（章首仍为分色标签），v2 已改写该行并提示实现以方案 §1.3 为准。

## 四、结论

**VERDICT: FAIL（v1）**。方案整体复用路径（阅读器抽取、同一 `MarkdownEditor`、Base UI 浮层、候选面板局部组件、提示词同步）与源码事实吻合，设计稿 v8 覆盖完整；但三处阻断缺陷需修订。v2 已逐条处理，其中 AD-6 待用户确认后复审。
