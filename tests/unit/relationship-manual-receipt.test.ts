import assert from "node:assert/strict"
import { test } from "node:test"
import { actionToolHints, chatActionNote, hasActionReceipt } from "../../src/lib/services/chat-action"
import type { ChatAction } from "../../src/lib/chat-parts"
import { isRelationshipApproval, type StagedSaveTurnAction } from "../../src/lib/staged-save"

const changes: StagedSaveTurnAction["batches"][number]["changes"] = ["a", "b"].map((id) => ({
  targetKind: "CHARACTER",
  targetId: id,
  targetLabel: id,
  novelId: "n",
  op: "modify",
  updatedAt: 1,
  request: {
    url: "/api/novels/n/characters/" + id,
    method: "PATCH",
    body: { expectedVersion: 1, relationships: [] },
  },
  items: [
    {
      key: id + ":relationships",
      field: "relationships",
      fieldLabel: "关系",
      summary: "两人是同门",
      before: "乙 · 旧识",
      after: "乙 · 同门",
    },
  ],
}))
// Stored action created by chat-turn.ts, never a client-originated ChatAction.
const staged: StagedSaveTurnAction = {
  kind: "stagedSave",
  batches: [{ batchKey: "character:a", label: "甲", novelId: "n", changes }],
}
const action = staged as unknown as ChatAction
const receipt = (ids: string[], ok = true) => ({
  toolName: "commitStagedChanges",
  input: {},
  output: {
    ok,
    committed: ids.map((targetId) => ({ targetKind: "CHARACTER", targetId, committedId: targetId, op: "modify" })),
    conflicts: [],
    errors: [],
  },
})
test("M2 服务端识别三阶段保存真实回执，部分提交、无关或失败回执不得报完成", () => {
  assert.ok(actionToolHints(action).includes("commitStagedChanges"))
  assert.match(chatActionNote(action), /commitStagedChanges/)
  assert.equal(hasActionReceipt(action, [receipt(["a", "b"])], false), true)
  assert.equal(hasActionReceipt(action, [receipt(["a"])], false), false)
  assert.equal(hasActionReceipt(action, [receipt(["x", "y"])], false), false)
  assert.equal(hasActionReceipt(action, [receipt(["a", "b"], false)], false), false)
  assert.equal(hasActionReceipt(action, [], false), false)
})

test("M2 关系名在流水线明确展示改前改后，批准延续不重复询问", () => {
  const note = chatActionNote(action)
  assert.match(note, /乙 · 旧识/)
  assert.match(note, /乙 · 同门/)
  assert.match(chatActionNote({ ...staged, relationshipApproved: true } as unknown as ChatAction), /已同意/)
})
test("M2 仅明确选择原关系风险题的强制继续可延续，否定、文本、其他题目不授权", () => {
  const q = { question: "是否保存关系？", options: ["取消本次提交", "强制继续"] }
  const risk = { questions: [q] }
  const answer = "【回答问题】是否保存关系？\n我的回答：强制继续"
  assert.equal(isRelationshipApproval(risk, answer), true)
  assert.equal(isRelationshipApproval(risk, "强制继续"), false)
  assert.equal(isRelationshipApproval(risk, answer.replace("强制继续", "不强制继续")), false)
  assert.equal(isRelationshipApproval(risk, answer.replace("强制继续", "取消本次提交")), false)
  assert.equal(isRelationshipApproval({ questions: [q, q] }, answer), false)
  assert.equal(
    isRelationshipApproval({ questions: [{ ...q, question: "是否保存世界？" }] }, answer.replace("关系", "世界")),
    false,
  )
  assert.equal(isRelationshipApproval({ ...risk, storyNavigation: {} }, answer), false)
})
