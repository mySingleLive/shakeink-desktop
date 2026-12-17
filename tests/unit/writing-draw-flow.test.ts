import assert from "node:assert/strict"
import { test } from "node:test"
import { actionToolHints, chatActionNote, hasActionReceipt } from "../../src/lib/services/chat-action"
import { nextStepDirective } from "../../src/lib/ai/next-step-directive"
import { stopForInteraction } from "../../src/lib/chat-parts"
import { CHAT_SYSTEM_CURRENT } from "../../src/lib/prompts/chat-system"
import { CHAT_SYSTEM_COMPACT_CURRENT } from "../../src/lib/prompts/chat-system-compact"
import type { ChatAction } from "../../src/lib/chat-parts"

const writing: ChatAction = { kind: "storyTask", task: "writing", targetKey: "chapter-outline:chapter-fixture", wordCount: 3000 }
const chapterId = "chapter-fixture"
const drawCall = (input: Record<string, unknown>, output: unknown) => ({ toolName: "drawChapterCandidates", input, output })
const step = (toolName: string, output: unknown) => ({ toolCalls: [{ toolName }], toolResults: [{ toolName, output }] })

test("WD-U01: 写作子任务只预装抽卡链，不再预装直写与抽卡前会被拦的工具", () => {
  const hints = actionToolHints(writing)
  assert.deepEqual([...hints].sort(), ["approveOutline", "checkChapterNarrative", "drawChapterCandidates", "getChapterCandidates", "getOutline"])
  for (const forbidden of ["generateChapterContent", "writeChapterContent", "improveChapterContent", "completeStoryTask", "askUserQuestion", "requestContentApproval"]) {
    assert.equal(hints.includes(forbidden), false, `不应预装 ${forbidden}`)
  }
  // 其它子任务行为不变
  assert.ok(actionToolHints({ kind: "storyTask", task: "prepare-writing" }).includes("completeStoryTask"))
})

test("WD-U02: 写作子任务指令块要求立刻抽卡，并明确 approveOutline 的版本衔接与禁止项", () => {
  const note = chatActionNote(writing)
  for (const required of [
    "checkChapterNarrative",
    "approveOutline",
    "使用它返回的 version",
    "drawChapterCandidates",
    "不得调用 askUserQuestion 询问下一步",
    "不得调用 completeStoryTask 收尾",
    "不得改用 generateChapterContent",
    "菜单选择即视为已确认本次成本与本章大纲认可",
  ]) assert.ok(note.includes(required), `指令块缺少：${required}`)
  assert.equal(note.includes("先approveOutline再generateChapterContent"), false, "旧的直写指令必须消失")
})

test("WD-U03: 写作子任务只认真实的抽卡回执", () => {
  const okDraw = { ok: true, draw: { chapterId, candidates: [{ id: "c1" }] } }
  assert.equal(hasActionReceipt(writing, [drawCall({ chapterId }, okDraw)], false), true)
  // 直写回执不再算完成
  assert.equal(hasActionReceipt(writing, [{ toolName: "generateChapterContent", input: { chapterId }, output: { ok: true, storyFocus: { key: `chapter-content:${chapterId}`, kind: "chapter-content" } } }], false), false)
  // 读候选不算回执
  assert.equal(hasActionReceipt(writing, [{ toolName: "getChapterCandidates", input: { chapterId }, output: { ok: true, draw: { chapterId, candidates: [{ id: "c1" }] } } }], false), false)
  // 抽卡失败 / 空候选 / 章节不匹配都不算
  assert.equal(hasActionReceipt(writing, [drawCall({ chapterId }, { ok: false, message: "失败" })], false), false)
  assert.equal(hasActionReceipt(writing, [drawCall({ chapterId }, { ok: true, draw: { chapterId, candidates: [] } })], false), false)
  assert.equal(hasActionReceipt(writing, [drawCall({ chapterId: "other" }, { ok: true, draw: { chapterId: "other", candidates: [{ id: "c1" }] } })], false), false)
  // 仅问答不算完成
  assert.equal(hasActionReceipt(writing, [{ toolName: "askUserQuestion", input: {}, output: { ok: true } }], true), false)
})

test("WD-U04: 写作子任务在闸门生效时不走精简档指令；闸门未生效时仍给确定的下一步", async () => {
  assert.equal(await nextStepDirective({ userId: "local-author", novelId: "novel-fixture", action: writing, gateActive: true }), null)
  const fallback = await nextStepDirective({ userId: "local-author", novelId: "novel-fixture", action: writing })
  assert.equal(fallback?.tool, "checkChapterNarrative")
  assert.equal(fallback?.exampleOverrides?.chapterId, chapterId)
  // 非写作动作行为不变（无作品时仍指示建书）
  const directive = await nextStepDirective({ userId: "local-author", novelId: null })
  assert.equal(directive?.tool, "startNovelFromChat")
})

test("WD-U05: 闸门拦下的问答不终止回合，其余失败仍保留「最多修正一次」保护", () => {
  const gateBlocked = { ok: false, code: "WRITING_DRAW_REQUIRED", message: "本轮唯一动作：立刻抽卡" }
  assert.equal(stopForInteraction([step("askUserQuestion", gateBlocked)]), false)
  assert.equal(stopForInteraction([step("askUserQuestion", gateBlocked), step("askUserQuestion", gateBlocked)]), false)
  // 参数无效等普通失败仍按原语义终止（两次即停）
  assert.equal(stopForInteraction([step("askUserQuestion", { ok: false, message: "参数无效" }), step("askUserQuestion", { ok: false, message: "参数无效" })]), true)
  assert.equal(stopForInteraction([step("askUserQuestion", { ok: true })]), true)
  assert.equal(stopForInteraction([step("proposePlan", gateBlocked), step("proposePlan", gateBlocked)]), false)
})

test("WD-U06: 两档系统提示都写明「任务菜单选择正文抽卡即视为已授权」", () => {
  for (const prompt of [CHAT_SYSTEM_CURRENT, CHAT_SYSTEM_COMPACT_CURRENT]) {
    assert.ok(prompt.includes("任务菜单选择「正文抽卡」"))
    assert.ok(prompt.includes("菜单选择即视为已确认本次成本与本章大纲认可"))
    assert.ok(prompt.includes("不再用 askUserQuestion 确认成本"))
  }
})
