# 649 候选稿布局测试用例 · 独立复审（v2）

> 审核对象：`docs/649-candidate-reader-layout-test-cases.md` v2。审核者：独立子代理（verifier，只读）。
> 结论：**VERDICT: FAIL**——两处阻断项。v3 已按本复审修订。

## 核对通过

- v1 三处阻断项已闭合：B-12 / B-12b；§3 既有测试更新清单经源码核对属实（CR611-59 `chapter-reader.test.ts:528-538`、CR611-75 `:670-680`、WB-274b `markdown-live-panels.test.ts:279-291`、B-12 `chat-message-tone-panels.test.ts:122-142`、`content-tabs.test.ts:67`、`text-selection-cards.test.ts` 仅测对话侧卡片）。
- v1 建议项已落实；设计稿 8 条配置与 AD-1 ～ AD-8 均有用例，矩阵一致；U-01 ～ U-09 与源码（`card-select-actions.ts:111-117`、`word-requirement.ts:10-13`、`draw-redraw.ts:36-41`）一致；真实 / 模拟区分符合 AGENTS.md。

## 阻断项

1. **全量浏览器回归命令不可执行**
   - 问题：v2 写 `node --import tsx --test --test-concurrency=1 tests/browser`；Node 24 下目录参数报 `ERR_UNSUPPORTED_DIR_IMPORT`（0 用例）。`scripts/check-workspace-surfaces.mjs` 的 `browser` 口径实为枚举 `*.test.ts` 并加 `--test-reporter=tap`。
   - **v3 处理**：改为 `node --import tsx --test --test-concurrency=1 --test-reporter=tap tests/browser/*.test.ts`，并注明可用 `node scripts/check-workspace-surfaces.mjs browser <label>`、不要把目录名直接传给 `--test`。

2. **B-22 未锁定两个 reader 同时挂载时的缩放步长（覆盖缺口，且是真实缺陷）**
   - 问题：`useReaderPageZoom` 每次调用向 window 注册一个 wheel 监听且无去重（`ChapterReader.tsx:263-276`）；内容 tab 保持挂载（`ContentTabs.tsx:27,237`）。正文与候选两个 reader 同时挂载时，两个监听对同一可见 reader 各乘一次 `factor`，单次滚轮页宽变化约 27%，而不是 `CR611-70` 的约 12.7%（`chapter-reader.test.ts:568-585`）。v2 的 B-22 只验「互不干扰」，会漏掉该回归。
   - **v3 处理**：方案 AD-1 增加「缩放监听去重（缺陷修复）」——改为模块级单例监听 + 引用计数；用例 B-22 改为断言双 reader 挂载时单次 Ctrl+滚轮步长为 `exp(0.12)` ≈ 12.7%（±2px）且另一 reader 不变，新增 B-22b 断言单 reader 步长不变（CR611-70 回归）。

## 建议项

- U-06「有值 → 原文」应改为「trim 后原文」（`card-select-actions.ts:114`）。→ **v3 已改。**
- U-08 ③「draft ≠ defaults」应明确只比较 `wordMin`/`wordBudget`；B-12 补「仅改数量不含字数句」。→ **v3 已改。**
- B-10 ⑤「点外部」应明确点击位置：改进浮层内、设置浮层外只关设置；两浮层之外两者皆关。→ **v3 拆为 ⑤a / ⑤b。**
- §3 CR611-75 行「窄面板下候选书页铺满」不实（候选 remount 宽度为 1200，`chapter-reader.test.ts:676`；窄面板由 B-17 覆盖）。→ **v3 已改。**
- B-24「title 为原因」实际在外层 `span`（`CandidatePanel.tsx:280`）；§0 补 `defaults`/`draft` 可空类型。→ **v3 已改。**

## 结论

**VERDICT: FAIL（v2）**。修订上述阻断项后方可进入 TDD 实现。v3 已逐条处理。
