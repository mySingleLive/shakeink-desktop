import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { relationshipLabelRequest, relationshipLabelResponse } from "../../src/lib/ai/relationship-labels"

const entry = { source: "甲", target: "乙", description: "共同在同一家书院求学。" }
const modelId = randomUUID()
const request = (entries: unknown[]) => relationshipLabelRequest.safeParse({ kind: "relationshipLabels", modelId, authRevision: 1, entries })

test("同步关系标签必须明确指定一个模型配置 UUID，不接受供应商型号、默认值或额外字段", () => {
  const base = { kind: "relationshipLabels", authRevision: 1, entries: [entry] }
  assert.equal(relationshipLabelRequest.safeParse(base).success, false)
  for (const invalid of [null, "", " ", "default", "fixture", [modelId]]) {
    assert.equal(relationshipLabelRequest.safeParse({ ...base, modelId: invalid }).success, false)
  }
  assert.equal(relationshipLabelRequest.safeParse({ ...base, modelId, roleType: "PROTAGONIST" }).success, false)
  assert.deepEqual(relationshipLabelRequest.parse({ ...base, modelId }), { ...base, modelId })
})

test("同步关系标签必须提供确认时的模型授权版本，且只能是正整数", () => {
  const base = { kind: "relationshipLabels", modelId, entries: [entry] }
  assert.equal(relationshipLabelRequest.safeParse(base).success, false)
  for (const authRevision of [null, "1", 0, -1, 1.5]) {
    assert.equal(relationshipLabelRequest.safeParse({ ...base, authRevision }).success, false)
  }
  assert.ok(relationshipLabelRequest.safeParse({ ...base, authRevision: 2 }).success)
})

test("同步关系标签只接受有界批次的必要字段，拒绝夹带的角色正文", () => {
  assert.ok(request([entry]).success)
  assert.ok(request(Array(8).fill(entry)).success)
  for (const bad of [
    [],
    Array(9).fill(entry),
    [{ ...entry, description: "  " }],
    [{ ...entry, description: "文".repeat(501) }],
    [{ ...entry, bio: "不应发送" }],
  ]) {
    assert.equal(request(bad).success, false)
  }
})

test("批内编号独立映射，拒绝重号、缺号、错号、占位、人物名和超长回答", () => {
  const response = relationshipLabelResponse([entry, entry])
  const first = { id: 1, relation: "同门" },
    last = { id: 2, relation: "师兄" }
  assert.deepEqual(response.parse({ labels: [last, first] }).labels, [last, first])
  assert.ok(response.safeParse({ labels: [first, { id: 2, relation: "" }] }).success)
  for (const labels of [
    [first],
    [first, first],
    [first, { id: 3, relation: "朋友" }],
    [last, { relation: "朋友" }],
    ...[
      "123",
      "none",
      "本方记录",
      "对方记录1",
      "未知",
      "师父。",
      "乙",
      "**师生**",
      "朝夕相伴的朋友",
      "师\n徒",
    ].map((relation) => [{ id: 1, relation }, last]),
  ]) {
    assert.equal(response.safeParse({ labels }).success, false)
  }
})
