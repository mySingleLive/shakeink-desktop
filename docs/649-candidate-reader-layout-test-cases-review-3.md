# 649 候选稿布局测试用例 · 独立复审（v3）

> 审核对象：`docs/649-candidate-reader-layout-test-cases.md` v3。审核者：独立子代理（verifier，只读）。
> 结论：**VERDICT: FAIL**——仅剩 1 处阻断项。v4 已按本复审修订。

## 核对通过

- v2 阻断项 ① 已闭合：§7 全量回归命令改为枚举 `*.test.ts` + `--test-reporter=tap`，并注明不要把目录名直接传给 `--test`（与 `scripts/check-workspace-surfaces.mjs:19` 一致）。
- v2 阻断项 ② 的核心已闭合：方案 AD-1 规定模块级单例监听 + 引用计数；B-22 / B-22b 已锁定单次步长。
- v2 建议项全部落实：U-06 trim、U-08 ③ 只比较 `wordMin`/`wordBudget`、B-12「仅改数量不含字数句」、B-10 ⑤a/⑤b、§3 CR611-75 复核、B-24 `span[title]`、§0 可空类型。
- 设计稿 8 条配置与 AD-1 ～ AD-8 均有覆盖；B-02 / B-03 / B-09 / B-11 / B-17 的期望与设计稿 v8 一致（12px、400 字重、`bg-foreground/12`、`bg-success/12`、`bg-primary/10`、420px / 248px、32px 按钮、640px 容器查询）；U-01 ～ U-10 与源码一致（`word-requirement.ts:10-13` target 3000 → `{2550,3450}`；`draw-redraw.ts:36-41` 边界）。

## 阻断项

1. **B-22 中「正文 reader 宽度不变」与共用 store 的设计矛盾**
   - 证据：用例 B-22；方案 §1.4 明确候选与正文共用 `useChapterReaderStore`；`ChapterReader.tsx:237` 在缩放结束时把 `pageWidth` 写入全局 store，:280-295 中正文 reader 的 `--reader-width` 订阅该值；`chapter-reader.test.ts` CR611-83（:818-830）与 CR611-74（:643-660）显示多 tab 共用并持久化该宽度。候选缩放后 store 变为 `w1`，切回正文时正文书页宽度也是 `w1`；且正文 tab 隐藏时宽度为 0，该断言没有判别力。
   - 风险：实现测试时会把该断言写成失败断言，或反过来改成每个 reader 独立宽度，违背「共用阅读设置」的批准行为。
   - **v4 处理**：B-22 改为「候选书页新宽 = 原宽 × exp(0.12)（绝对容差 ±2px，不得翻倍为 ×exp(0.24)）；共用 store 的 `pageWidth` 等于该结果，切回正文 tab 后正文书页宽度为同一 `pageWidth`（不叠加第二次缩放）」，删除「宽度不变」。

## 建议项

- B-22 写明「新宽 = 原宽 × exp(0.12)，绝对容差 ±2px」（与 `chapter-reader.test.ts:575` 一致）。→ **v4 已改。**
- 覆盖矩阵 AD-1 行未列 B-22 / B-22b。→ **v4 已补。**
- B-17 只在 ≤560 验证次要文本隐藏，未锁定 640px 断点。→ **v4 新增 B-17b（640 隐藏 / 641 显示）。**
- U-07 补边界 `range{18000,20000}` → `{18000,20000}`。→ **v4 已补。**

## 结论

**VERDICT: FAIL（v3）**。修订 B-22 后即可进入 TDD 实现，其余内容无需改动。v4 已逐条处理。
