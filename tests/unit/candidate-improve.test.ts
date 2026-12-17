import assert from "node:assert/strict"
import { test } from "node:test"
import { readFileSync } from "node:fs"
import { improveMessage } from "../../src/lib/card-select-actions"
import { candidateImproveSend, candidateWordDefaults } from "../../src/lib/candidate-improve"
import { REDRAW_DEFAULT_COUNT, redrawWordRangeError } from "../../src/lib/draw-redraw"
import type { WordRequirement } from "../../src/lib/word-requirement"

// 649 单测：候选稿页面改进抽卡（U-01 ～ U-10，见 docs/649-candidate-reader-layout-test-cases.md §1）。

const input = { chapterTitle: "断刃", label: "沉浸氛围", chapterId: "ch-1", candidateId: "cand-1" }
const base = "以《断刃》候选稿 沉浸氛围（chapterId: ch-1，candidateId: cand-1）为基础改进，再抽 "
const rangeClause = (min: number, max: number) => `字数范围调整为 ${min}～${max} 字（仅本批候选，不改卷章大纲）。`
const NO_FEEDBACK = "（无具体意见，按三个改进方向各自判断）"

test("U-01 improveMessage 不传 settings 时文案与现状逐字相同", () => {
  assert.equal(
    improveMessage(input, "加强开篇冲突"),
    `${base}3 份候选。我的意见：加强开篇冲突`
  )
  assert.equal(improveMessage(input), `${base}3 份候选。我的意见：${NO_FEEDBACK}`)
})

test("U-02 settings.count=5 只改数量，其余不变", () => {
  assert.equal(
    improveMessage(input, "加强开篇冲突", { count: 5 }),
    `${base}5 份候选。我的意见：加强开篇冲突`
  )
  assert.equal(
    improveMessage(input, "加强开篇冲突", { count: REDRAW_DEFAULT_COUNT }),
    `${base}3 份候选。我的意见：加强开篇冲突`
  )
})

test("U-03 不传 defaults 的合法字数范围强制附句", () => {
  assert.equal(
    improveMessage(input, "加强开篇冲突", { wordMin: 2000, wordBudget: 3000 }),
    `${base}3 份候选。${rangeClause(2000, 3000)}我的意见：加强开篇冲突`
  )
  assert.equal(
    improveMessage(input, "加强开篇冲突", { count: 5, wordMin: 2000, wordBudget: 3000 }),
    `${base}5 份候选。${rangeClause(2000, 3000)}我的意见：加强开篇冲突`
  )
  // 仅给出其中一个视为非法调用：不附句、不抛错
  assert.equal(
    improveMessage(input, "加强开篇冲突", { wordMin: 2000 }),
    `${base}3 份候选。我的意见：加强开篇冲突`
  )
  assert.equal(
    improveMessage(input, "加强开篇冲突", { wordBudget: 3000 }),
    `${base}3 份候选。我的意见：加强开篇冲突`
  )
})

test("U-04 字数范围与 defaults 相同不附句（未改动基线，不覆盖）", () => {
  assert.equal(
    improveMessage(input, "加强开篇冲突", {
      wordMin: 2000,
      wordBudget: 3000,
      defaults: { wordMin: 2000, wordBudget: 3000 },
    }),
    `${base}3 份候选。我的意见：加强开篇冲突`
  )
  assert.equal(
    improveMessage(input, "加强开篇冲突", {
      count: 5,
      wordMin: 2000,
      wordBudget: 3000,
      defaults: { wordMin: 2000, wordBudget: 3000 },
    }),
    `${base}5 份候选。我的意见：加强开篇冲突`
  )
})

test("U-05 字数范围与 defaults 不同附句（任一不同即覆盖）", () => {
  assert.equal(
    improveMessage(input, "加强开篇冲突", {
      wordMin: 1800,
      wordBudget: 2200,
      defaults: { wordMin: 2000, wordBudget: 3000 },
    }),
    `${base}3 份候选。${rangeClause(1800, 2200)}我的意见：加强开篇冲突`
  )
  assert.equal(
    improveMessage(input, "加强开篇冲突", {
      wordMin: 1800,
      wordBudget: 3000,
      defaults: { wordMin: 2000, wordBudget: 3000 },
    }),
    `${base}3 份候选。${rangeClause(1800, 3000)}我的意见：加强开篇冲突`
  )
})

test("U-06 feedback 为空串 / 纯空白回落到默认意见，有值取 trim 后原文", () => {
  for (const empty of ["", "   ", " \n\t "]) {
    assert.equal(improveMessage(input, empty), `${base}3 份候选。我的意见：${NO_FEEDBACK}`)
  }
  assert.equal(improveMessage(input, "  加强开篇冲突  "), `${base}3 份候选。我的意见：加强开篇冲突`)
  assert.equal(
    improveMessage(input, "\n第二段意见\n", { count: 2 }),
    `${base}2 份候选。我的意见：第二段意见`
  )
})

test("U-07 candidateWordDefaults 三态：正常 / 无上限 / 缺失 / 越界", () => {
  const cases: { requirement: WordRequirement | null | undefined; expected: { wordMin: number; wordBudget: number } | null }[] = [
    { requirement: { kind: "range", min: 2400, max: 3000 }, expected: { wordMin: 2400, wordBudget: 3000 } },
    { requirement: { kind: "target", target: 3000 }, expected: { wordMin: 2550, wordBudget: 3450 } },
    { requirement: { kind: "range", min: 18000, max: 20000 }, expected: { wordMin: 18000, wordBudget: 20000 } },
    { requirement: { kind: "minimum", min: 2000 }, expected: null },
    { requirement: null, expected: null },
    { requirement: undefined, expected: null },
    { requirement: { kind: "range", min: 30000, max: 40000 }, expected: null },
    // target 推导上限越界（3000 × 115% = 3450 合法；20000 × 115% = 23000 越界）
    { requirement: { kind: "target", target: 20000 }, expected: null },
  ]
  for (const { requirement, expected } of cases) {
    assert.deepEqual(candidateWordDefaults(requirement), expected, JSON.stringify(requirement))
  }
})

test("U-08 candidateImproveSend 四态：有记忆 / 无记忆未改动 / 无记忆已改动 / 预填无效", () => {
  const defaults = { wordMin: 2400, wordBudget: 3000 }
  const feedback = "加强开篇冲突"

  // ① 有记忆未改动（source=main）：强制附字数句、save=null、notice=false，count 取记忆
  const s1 = candidateImproveSend({
    ...input,
    feedback,
    memory: { count: 4, wordMin: 2400, wordBudget: 3000 },
    draft: null,
    defaults,
    source: "main",
  })
  assert.equal(s1.message, `${base}4 份候选。${rangeClause(2400, 3000)}我的意见：${feedback}`)
  assert.equal(s1.save, null)
  assert.equal(s1.notice, false)

  // ② 无记忆未改动（source=main）：不附字数句、默认 3、save=null、notice=false
  const s2 = candidateImproveSend({ ...input, feedback, memory: null, draft: null, defaults, source: "main" })
  assert.equal(s2.message, `${base}${REDRAW_DEFAULT_COUNT} 份候选。我的意见：${feedback}`)
  assert.equal(s2.save, null)
  assert.equal(s2.notice, false)

  // ③ 无记忆已改动（source=settings，draft 与 defaults 不同）：附字数句、count 取 draft、save=draft、notice=false
  const draft3 = { count: 5, wordMin: 1800, wordBudget: 2200 }
  const s3 = candidateImproveSend({ ...input, feedback, memory: null, draft: draft3, defaults, source: "settings" })
  assert.equal(s3.message, `${base}5 份候选。${rangeClause(1800, 2200)}我的意见：${feedback}`)
  assert.deepEqual(s3.save, draft3)
  assert.equal(s3.notice, false)

  // ④ 预填无效且无记忆（source=main）：不附字数句、默认 3、save=null、notice=true
  const s4 = candidateImproveSend({ ...input, feedback, memory: null, draft: null, defaults: null, source: "main" })
  assert.equal(s4.message, `${base}${REDRAW_DEFAULT_COUNT} 份候选。我的意见：${feedback}`)
  assert.equal(s4.save, null)
  assert.equal(s4.notice, true)
})

test("U-08b candidateImproveSend 设置浮层与记忆边界", () => {
  const defaults = { wordMin: 2400, wordBudget: 3000 }
  const feedback = "加强开篇冲突"

  // 无记忆未改动（source=settings，draft == defaults）：不附句，仅改数量，save=draft
  const unchanged = { count: 5, wordMin: 2400, wordBudget: 3000 }
  const a = candidateImproveSend({ ...input, feedback, memory: null, draft: unchanged, defaults, source: "settings" })
  assert.equal(a.message, `${base}5 份候选。我的意见：${feedback}`)
  assert.deepEqual(a.save, unchanged)
  assert.equal(a.notice, false)

  // 有合法记忆（source=settings，draft 未改动）：仍强制附句，save=draft
  const fromMemory = { count: 3, wordMin: 2400, wordBudget: 3000 }
  const b = candidateImproveSend({ ...input, feedback, memory: fromMemory, draft: fromMemory, defaults, source: "settings" })
  assert.equal(b.message, `${base}3 份候选。${rangeClause(2400, 3000)}我的意见：${feedback}`)
  assert.deepEqual(b.save, fromMemory)
  assert.equal(b.notice, false)

  // 有合法记忆（source=settings，draft 改动）：按草稿范围强制附句，save=draft
  const edited = { count: 5, wordMin: 1800, wordBudget: 2200 }
  const c = candidateImproveSend({ ...input, feedback, memory: fromMemory, draft: edited, defaults, source: "settings" })
  assert.equal(c.message, `${base}5 份候选。${rangeClause(1800, 2200)}我的意见：${feedback}`)
  assert.deepEqual(c.save, edited)
  assert.equal(c.notice, false)

  // 无记忆且预填无效（defaults=null），作者在设置浮层填入合法范围：附字数句（无 defaults 可比较）
  const filled = { count: 3, wordMin: 1500, wordBudget: 2500 }
  const d = candidateImproveSend({ ...input, feedback, memory: null, draft: filled, defaults: null, source: "settings" })
  assert.equal(d.message, `${base}3 份候选。${rangeClause(1500, 2500)}我的意见：${feedback}`)
  assert.deepEqual(d.save, filled)
  assert.equal(d.notice, false)

  // 有合法记忆（source=main）：即使记忆范围等于 defaults 也强制附句
  const e = candidateImproveSend({
    ...input,
    feedback,
    memory: { count: 3, wordMin: 2400, wordBudget: 3000 },
    draft: null,
    defaults,
    source: "main",
  })
  assert.equal(e.message, `${base}3 份候选。${rangeClause(2400, 3000)}我的意见：${feedback}`)
  assert.equal(e.save, null)
  assert.equal(e.notice, false)
})

test("U-09 redrawWordRangeError 边界（回归）", () => {
  assert.equal(redrawWordRangeError(1, 1), null)
  assert.equal(redrawWordRangeError(1, 20000), null)
  const over = redrawWordRangeError(1, 20001)
  assert.ok(over !== null && over.includes("上限"), `应提示上限超限，实际：${over}`)
  assert.equal(redrawWordRangeError(3000, 2000), "下限不能大于上限")
  const nonIntLow = redrawWordRangeError(1500.5, 2000)
  assert.ok(nonIntLow !== null && nonIntLow.includes("整数"), `应提示整数，实际：${nonIntLow}`)
  const nonIntHigh = redrawWordRangeError(1000, 2000.5)
  assert.ok(nonIntHigh !== null && nonIntHigh.includes("整数"), `应提示整数，实际：${nonIntHigh}`)
})

test("U-10 提示词与工具描述同步底稿改进数量与字数口径", () => {
  const source = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8")
  const chatSystem = source("src/lib/prompts/chat-system.ts")
  const compact = source("src/lib/prompts/chat-system-compact.ts")
  const tools = source("src/lib/ai/tools.ts")
  const clause = "底稿改进文案指定「再抽 N 份」传 count=N，指定「字数范围调整为 X～Y 字」传 wordMin=X、wordBudget=Y（仅本批候选，不改卷章大纲）"

  // chat-system.ts 三点十 4 底稿改进条款（位于「换一批」条款之前）
  const iteration = chatSystem.indexOf("4. 【迭代】")
  const clauseAt = chatSystem.indexOf(clause)
  const regen = chatSystem.indexOf("作者「换一批」时", iteration)
  assert.ok(iteration >= 0, "缺少三点十第 4 条【迭代】")
  assert.ok(clauseAt > iteration, "底稿改进 clause 应位于【迭代】条款内")
  assert.ok(regen > clauseAt, "底稿改进 clause 应补在底稿改进条款、换一批条款之前")

  // tools.ts drawChapterCandidates 描述同步
  assert.ok(tools.includes("drawChapterCandidates: tool({"))
  assert.ok(tools.includes("传 baseCandidateId + feedback 再抽 3 份；底稿改进文案指定"))
  assert.ok(tools.includes(clause), "drawChapterCandidates 描述缺少同步口径")

  // 只补底稿改进，换一批条款保持原口径；compact 不改
  assert.ok(
    chatSystem.includes("文案指定「重新抽 N 张」传 count=N，指定「字数范围调整为 X～Y 字」传 wordMin=X、wordBudget=Y（仅本批候选，不改卷章大纲）。"),
    "chat-system 换一批条款应保持原口径"
  )
  assert.ok(
    tools.includes("文案指定「重新抽 N 张」传 count=N，指定「字数范围调整为 X～Y 字」传 wordMin=X、wordBudget=Y（悬浮框设置，仅本批候选，不改卷章大纲）。"),
    "tools.ts 换一批条款应保持原口径"
  )
  assert.ok(!compact.includes("底稿改进文案指定"), "chat-system-compact.ts 不应新增该条款")
  assert.ok(!compact.includes("baseCandidateId"), "chat-system-compact.ts 维持现状")
})
