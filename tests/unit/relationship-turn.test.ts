import assert from "node:assert/strict"
import test from "node:test"
import type { ToolSet } from "ai"
import { relationshipTurn } from "../../src/lib/services/relationship-turn"

test("677 保存回执直接生成中文结果，区分失败、部分提交和未执行的级联", () => {
  const result = (output: unknown) =>
    relationshipTurn({}, [{ toolName: "commitStagedChanges", output }], false).summary()
  const saved = { ok: true, committed: [{ targetLabel: "甲" }] }
  assert.equal(result(saved), "已保存 1 位人物的关系修改。")
  assert.equal(
    result({ ...saved, conflicts: [{}], errors: [{}], cascade: [{}, {}] }),
    "已保存 1 位人物的关系修改。1 项版本冲突，1 项提交失败，未保存的修改已保留。另有 2 项级联建议，尚未执行。"
  )
  assert.equal(result({ ok: false, committed: [{}] }), "未确认保存，修改已保留。")
  assert.equal(result({ ok: true, committed: [] }), "未确认保存，修改已保留。")
})

function fixture(risk = "low", approved = false) {
  const events: string[] = []
  const tools = Object.fromEntries(
    ["createWorld", "commitStagedChanges", "analyzeStagedImpact"].map((name) => [
      name,
      {
        execute: async () => {
          events.push(name)
          return { ok: risk !== "failed", risk }
        },
      },
    ])
  ) as unknown as ToolSet
  const gate = relationshipTurn(tools, [], approved)
  const call = async (name: string) =>
    gate.tools[name].execute!({}, { toolCallId: name, messages: [], context: {} }) as Promise<{ ok: boolean }>
  return {
    gate,
    events,
    analyze: () => call("analyzeStagedImpact"),
    commit: () => call("commitStagedChanges"),
  }
}
test("677 关系回合只暴露影响分析和提交，拒绝先写、并发及重复提交", async () => {
  const { gate, events, analyze, commit } = fixture()
  assert.deepEqual(Object.keys(gate.tools).sort(), ["analyzeStagedImpact", "commitStagedChanges"])
  assert.equal((await commit()).ok, false)
  const [, early] = await Promise.all([analyze(), commit()])
  assert.equal(early.ok, false)
  assert.equal(gate.next(), "commitStagedChanges")
  await Promise.all([commit(), commit()])
  assert.equal(gate.next(), null)
  assert.deepEqual(events, ["analyzeStagedImpact", "commitStagedChanges"])
})
test("677 失败或高风险不写，正式确认后重新核对，已提交的回合不重复写入", async () => {
  for (const risk of ["failed", "high"]) {
    const { gate, events, analyze, commit } = fixture(risk)
    await analyze()
    assert.equal(gate.needsApproval(), risk === "high")
    assert.equal((await commit()).ok, false)
    assert.deepEqual(events, ["analyzeStagedImpact"])
  }
  const { events, analyze, commit } = fixture("high", true)
  await analyze()
  assert.equal((await commit()).ok, true)
  assert.equal(events.length, 2)
  const prior = relationshipTurn(
    {},
    [{ toolName: "commitStagedChanges", output: { ok: true, committed: [{}] } }],
    false
  )
  assert.equal(prior.next(), null)
  assert.equal(
    relationshipTurn(
      {},
      [{ toolName: "commitStagedChanges", output: { ok: true, committed: [], errors: [{}] } }],
      false
    ).next(),
    "analyzeStagedImpact"
  )
})
