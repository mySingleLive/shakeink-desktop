import assert from "node:assert/strict"
import test from "node:test"

import {
  parseCharacterDraft,
  profileError,
  profileText,
  toForm,
} from "../../src/components/content/character-profile-form"
import type { CharacterRecord } from "../../src/components/content/types"

const sample = {
  name: "冬青", occupation: "送信人", bio: "", personality: "",
  age: "", gender: "", height: "", weight: "", build: "", faceShape: "",
  appearance: "", clothing: "", tastes: "", habits: "", catchphrase: "",
  dialogueStyle: "", sampleDialogue: "", desires: "", fears: "",
  abilities: "", backstory: "", growthArc: "",
} as CharacterRecord

test("C1 角色草稿保留内层 Markdown 围栏、旧字段和原文，空或不可识别的 JSON 禁止采用", () => {
  const excerpt = "### 山门\n\n> 门外\n\n```mermaid\ngraph LR\n A-->B\n```"
  const json = JSON.stringify({ personality: excerpt, signatureAction: "**转身**", arcStages: [] })
  const parsed = parseCharacterDraft("收到\n```json\n" + json + "\n```\n完")
  assert.equal(parsed?.personality, excerpt)
  assert.equal(parsed?.habits, "**转身**")
  assert.deepEqual(parsed?.arcStages, [])
  for (const raw of ["garbage", "[{}]", "{}", '{"invalid":true}', '{"name":42}', '{"beliefs":42}'])
    assert.equal(parseCharacterDraft(raw), null)
})

test("C1 在视图和草稿中保留超长导入，含观念。异常指向对应页，纠正后可保存", () => {
  const fields = { bio: "人".repeat(310), beliefs: { worldview: "观".repeat(1001) } }
  const form = toForm({ ...sample, ...fields })
  assert.equal(form.bio, fields.bio)
  assert.equal(form.beliefs.worldview, fields.beliefs.worldview)
  assert.equal(parseCharacterDraft(JSON.stringify(fields))?.beliefs?.worldview, fields.beliefs.worldview)
  assert.equal(profileError(form)?.tab, "identity")
  form.bio = form.bio.slice(0, 300)
  assert.equal(profileError(form)?.tab, "psyche")
  form.beliefs.worldview = "信念"
  assert.equal(profileError(form), null)
  form.name = "   "
  assert.match(profileError(form)!.message, /姓名/)
})

test("C2 正文、心理和能力每项 Markdown 上限均含标记，临界值允许，超限禁止", () => {
  const form = toForm(sample)
  for (const [key, spec] of Object.entries(profileText)) {
    assert.equal(profileError({ ...form, [key]: "段".repeat(spec.max) }), null)
    const error = profileError({ ...form, [key]: "段".repeat(spec.max - 1) + "**" })
    assert.equal(error?.tab, spec.tab)
    assert.ok(error?.message.includes(spec.label))
  }
  assert.equal(profileError({ ...form, arcStages: [{ id: "1", isDebut: false, name: "春", markers: [], startChapter: null, description: "段".repeat(2001), changes: [], tags: [] }] })?.tab, "arc")
})

test("C1 异常的非空草稿数组不能清空现有记录；保留明确传入的空数组", () => {
  for (const key of ["relationships", "aliases", "personalityTags", "arcStages", "motivations"]) {
    for (const invalid of [[123], [""], [{}], [null]]) {
      assert.equal(parseCharacterDraft(JSON.stringify({ [key]: invalid, name: "春" })), null)
    }
    assert.deepEqual(parseCharacterDraft(JSON.stringify({ [key]: [] })), { [key]: [] })
  }
  const valid = {
    aliases: ["青鸟"], personalityTags: ["果断"],
    relationships: [{ target: "秋", description: "**友人**", characterId: null }],
    motivations: [{ items: [{ text: "见到朋友", importance: 2 }] }],
  }
  assert.deepEqual(parseCharacterDraft(JSON.stringify(valid)), valid)
})

test("C1 姓名、职业与旧经历限制适用于草稿，存量只读文不妨碍其他字段修改", () => {
  const form = toForm(sample)
  for (const key of ["name","gender","age","occupation","height","weight","build","faceShape","backstory","growthArc"]) {
    const max = key === "occupation" ? 100 : key === "backstory" || key === "growthArc" ? 5000 : 50
    const valid = { ...form, [key]: "文".repeat(max) }
    assert.equal(profileError(valid), null)
    const invalid = { ...form, [key]: "文".repeat(max + 1) }
    assert.ok(profileError(invalid), key)
  }
  const existing = { ...sample, backstory: "夏".repeat(5010), growthArc: "春".repeat(5020) }
  assert.equal(profileError({ ...toForm(existing), name: "乙" }, existing), null)
})
