# 649 候选稿布局技术方案 · 独立复审（v3）

> 审核对象：`docs/649-candidate-reader-layout-plan.md` v3。审核者：独立子代理（verifier，只读）。
> 结论：**VERDICT: FAIL**——两处阻断项；其余为建议项。v4 已按本复审修订。

## 阻断项

1. **AD-6 仍属未经确认的偏离，「按推荐项执行」不成立**
   - 问题：方案与台账称方案 A（读取本章规划档）为「按推荐项执行」，但方案自述设计稿 Q9 原推荐是「取候选当前档位、零新增读取」（即 B），设计稿 Q9 块也写明「原推荐为…」。批准口径是「Q1–Q10 按设计稿推荐项执行」，用户对 A / B 仅答「继续」，仓库内没有证据显示提问时推荐了 A。按现有证据，A 是非推荐备选，却被写成推荐项并写入批准台账。
   - 证据：方案 v3 AD-6；`docs/implementation-boundaries.md` 顶部登记；设计稿 Q9 块。
   - 建议：按批准推荐实现 B（零新增读取）；或补记用户明确选 A 的记录，并如实改写台账与设计稿措辞。
   - **v4 处理**：回到设计稿 Q9 推荐（候选当前档位、零新增读取、无接口变更），浮层说明文案保持设计稿原文；台账与设计稿 Q9 措辞同步回退；已知局限与后续可选方案写入 AD-6。

2. **AD-5 越界闭环漏了改进浮层的主按钮**
   - 问题：AD-5 只处理设置浮层内主按钮禁用。默认档 > 20000 且作者未开设置、直接点改进浮层「生成 N 张新候选」时：按 AD-7「与 defaults 相同不附字数句」会发出无字数消息；若附带覆盖，`chapter-draw.ts:122` 以 400 拒绝。两种结果都不闭环，且两按钮同名，「主按钮」指代不清。
   - 建议：明确该状态下改进浮层主按钮禁用并显示同一提示（或发送不带覆盖且界面明示），补浏览器用例；两按钮文案区分。
   - **v4 处理**：设置浮层主按钮「生成新候选」在越界时禁用；改进浮层主按钮「生成 N 张新候选」保持可用、发送时不带字数覆盖并在浮层内显示说明行；两按钮文案在 §1.7 与 AD-4 / AD-5 明确区分；补浏览器用例。

## 建议项

- §1.7「主按钮文案为『生成新候选』；主按钮文案随数量变化」自相矛盾；设计稿规格表为固定「生成新候选」，AD-5 写「生成 {count} 张新候选」。→ **v4 已统一**：设置浮层主按钮 =「生成新候选」；改进浮层主按钮 =「生成 {N} 张新候选」。
- §4「详情响应类型增加 chapterWordRange」应明确为顶层 `{ candidate, chapterWordRange? }` 并同步 `CandidatePanel.tsx:59` 的泛型。→ **v4 已移除该改动**（AD-6 回到零新增读取）。
- 方案 A 失败路径：`safeParse` 失败返回 null 已闭合，但规划 `findUnique` 抛错会让详情 GET 新增 500。→ **v4 不再读取规划档**，该风险消失（若后续启用方案 A，需捕获降级 null）。
- Base UI 1.8 内层 Popover Root 复用外层 tree（`PopoverRoot.mjs:89-95`），`useDismiss.js:106` 据此阻断外层 Esc：内层 Root 须留在改进浮层的 React 子树内；Portal 化后悬停须在 Popup 上处理 enter / leave（对话侧靠 `wrapRef` 包裹，`CandidateDrawCard.tsx:203`）。→ **v4 已写入 AD-5**。
- `wordBounds` 对 `minimum` 返回 `max: null`（`word-requirement.ts:10-12`），应明示归入留空态；对话侧默认取 `draw.wordMin/wordBudget`（`CandidateDrawCard.tsx:108`），宜注明两处默认来源差异。→ **v4 已写入 AD-5 / AD-6**。

## 已核实

- AD-7 可实现且零影响：`improveMessage`（`card-select-actions.ts:111-117`）增可选 `settings.defaults`，全仓 11 处调用（内部 197/214/223/242/251/259/280；外部 `ScoreHoverCard.tsx:60`、`ScoreReportPanel.tsx:336`、`CandidateActionPanel.tsx:170`、`CandidatePanel.tsx:155`）不传即逐字不变。
- 其余建议项已落实：顶层字段 + safeParse（v4 已不需要）、showWords 控章首与结尾字数、超档 `text-destructive`、多 reader 共存用例、浏览器命令口径（`.nvmrc`=24；`scripts/check-workspace-surfaces.mjs:18` 为 `--test-concurrency=1`）。设计稿 v8 除上述文案外逐条一致。

## 结论

**VERDICT: FAIL（v3）**。仅 AD-6 确认口径与 AD-5 越界路径两处待修订，修后可快速复审。v4 已逐条处理。
