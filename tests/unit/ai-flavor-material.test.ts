import assert from "node:assert/strict"
import test from "node:test"
import {
  characterMaterial, foreshadowMaterial, itemMaterial,
  sceneMaterial, settingMaterial, worldMaterial,
} from "../../src/components/content/ai-flavor-material"
import { normalizeContent } from "../../src/components/content/setting-content"

test("角色只读取档案叙述，排除身份、弧线、关系和属性，采用前校验字数", () => {
  const form = {
    name: "私密", occupation: "私密", relationships: [{ description: "私密" }],
    attributes: [{ value: "私密" }], backstory: "私密", arcStages: [{ name: "私密" }],
    bio: "简介", personality: "描述", fears: "恐惧", abilities: "  ",
  }
  const draft = characterMaterial(form)
  assert.deepEqual(draft.fields, [
    { field: "bio", label: "角色简介", text: "简介" },
    { field: "personality", label: "人物描述", text: "描述" },
    { field: "fears", label: "核心恐惧", text: "恐惧" },
  ])
  assert.throws(() => draft.apply({ bio: "字".repeat(301) }, { bio: "简介" }), /300/)
  assert.throws(() => draft.apply({ name: "替换" }, { name: "私密" }))
  assert.deepEqual(draft.apply({ fears: "新" }, { fears: "恐惧" }), { ...form, fears: "新" })
})

test("物品多字段定点写入与撤销不改动等级、属性、功效名称或同文的另一行", () => {
  const form = {
    description: "原文", appearance: "錾花", acquisition: "承袭",
    levels: ["私密"], attributes: ["私密"],
    effects: [{ name: "私密甲", description: "功效" }, { name: "私密乙", description: "功效" }],
  }
  const draft = itemMaterial(form)
  assert.deepEqual(draft.fields.map(f => f.field), [
    "description", "appearance", "acquisition", "effects.0.description", "effects.1.description",
  ])
  assert.doesNotMatch(JSON.stringify(draft.fields), /私密/)
  const next = { "effects.1.description": "新功效", description: "新文" }
  const expected = { "effects.1.description": "功效", description: "原文" }
  const revised = draft.apply(next, expected)
  assert.equal(form.effects[1].description, "功效")
  assert.deepEqual(revised, {
    ...form, description: "新文",
    effects: [form.effects[0], { name: "私密乙", description: "新功效" }],
  })
  assert.deepEqual(itemMaterial(revised).apply(expected, next), form)
  assert.equal(itemMaterial(revised).structure, draft.structure)
  const swapped = itemMaterial({ ...form, effects: [...form.effects].reverse() })
  assert.deepEqual(swapped.fields, draft.fields)
  assert.notEqual(swapped.structure, draft.structure)
  assert.throws(() => draft.apply({ ...next, "effects.1.description": "字".repeat(501) }, expected), /500/)
  assert.throws(() => draft.apply(next, { ...expected, description: "已改变" }))
  assert.equal(form.effects[1].description, "功效")
})

test("场景和世界观排除坐标、归属、图片与隐藏属性，保持换行和标点", () => {
  const form = {
    description: "  第一行。\r\n河岸🌳  ", name: "私密", parentId: "私密", coordinates: "私密",
    factionId: "私密", attributes: ["私密"], exteriorImageUrl: "私密",
    entryMethod: "从正门进入。", backstory: "旧宅", exteriorDescription: "墙外", interiorDescription: "院内",
  }
  const scene = sceneMaterial(form)
  assert.deepEqual(scene.fields.map(f => f.field), [
    "description", "backstory", "entryMethod", "exteriorDescription", "interiorDescription",
  ])
  assert.doesNotMatch(JSON.stringify(scene.fields), /私密/)
  assert.deepEqual(scene.apply({ backstory: "老宅" }, { backstory: "旧宅" }), { ...form, backstory: "老宅" })
  assert.throws(() => scene.apply({ entryMethod: "字".repeat(5001) }, { entryMethod: form.entryMethod }))
  const world = worldMaterial(form)
  assert.deepEqual(world.fields, [{ field: "description", label: "世界观介绍", text: form.description }])
  assert.deepEqual(world.apply({ description: "新" }, { description: form.description }), { ...form, description: "新" })
})

test("设定按类型选取，隐藏的旧字段、对象标识、概念名和规则条件不进入检测", () => {
  const raw = {
    trigger: "私密", limitation: "私密", ability: "功能", text: "正文",
    style: "风格", referenceCases: "案例", dialogueMark: "CORNER_BRACKET",
    factions: [{ id: "私密", name: "私密", description: "介绍", relations: "私密" }],
    concepts: [{ term: "私密", explanation: "解释", notes: "私密" }],
  }
  for (const [type, names] of [
    ["GOLD_FINGER", ["ability"]], ["WORLD_HISTORY", ["text"]],
    ["STYLE", ["style", "referenceCases"]], ["FACTION", ["factions.0.description"]],
    ["CONCEPT", ["concepts.0.explanation"]],
  ] as const) {
    const draft = settingMaterial(type, normalizeContent(type, raw))
    assert.deepEqual(draft.fields.map(f => f.field), names)
    assert.doesNotMatch(JSON.stringify(draft.fields), /私密/)
  }
  const source = normalizeContent("CONCEPT", raw)
  const updated = settingMaterial("CONCEPT", source).apply(
    { "concepts.0.explanation": "修订" }, { "concepts.0.explanation": "解释" },
  )
  assert.deepEqual(updated, { ...source, concepts: [{ ...raw.concepts[0], explanation: "修订" }] })
  const changedTerm = normalizeContent("CONCEPT", { concepts: [{ term: "另一概念", explanation: "解释" }] })
  assert.notEqual(settingMaterial("CONCEPT", source).structure, settingMaterial("CONCEPT", changedTerm).structure)
  assert.equal(settingMaterial("CONCEPT", source).structure, settingMaterial("CONCEPT", updated).structure)
})

test("等级体系仅检查当前形态的介绍，保留路径、层级、能力名称与进阶条件", () => {
  const source = normalizeContent("LEVEL_SYSTEM", {
    form: "MULTI_PATHWAY", description: "介绍", rules: "私密",
    levels: [{ description: "私密" }], pathways: [{
      name: "私密", description: "途径", levels: [{ name: "私密", children: [{
        name: "私密", condition: "私密", description: "子级",
        abilities: [{ name: "私密", description: "表现" }],
      }] }],
    }],
  })
  const draft = settingMaterial("LEVEL_SYSTEM", source)
  assert.deepEqual(draft.fields.map(f => f.text), ["介绍", "途径", "子级", "表现"])
  assert.doesNotMatch(JSON.stringify(draft.fields), /私密/)
  const field = draft.fields[3].field
  const revised = draft.apply({ [field]: "新表现" }, { [field]: "表现" })
  assert.deepEqual(revised, JSON.parse(JSON.stringify(source).replace("表现", "新表现")))
})

test("伏笔只校验内容，拒绝篡改备注、空替换、未知字段、超长和过期快照", () => {
  const form = { content: "谜面", note: "备注", plannedChapter: 22, title: "标题", expectation: "回收" }
  const draft = foreshadowMaterial(form)
  assert.deepEqual(draft.fields.map(f => [f.field, f.text]), [["content", "谜面"]])
  for (const key of ["note", "plannedChapter", "constructor", "__proto__", "unknown"]) {
    assert.throws(() => draft.apply({ [key]: "插入" }, { [key]: "备注" }))
  }
  for (const content of ["", "  ", "字".repeat(20001)]) {
    assert.throws(() => draft.apply({ content }, { content: "谜面" }))
  }
  assert.throws(() => draft.apply({ content: "新" }, {}))
  assert.throws(() => draft.apply({ content: "新" }, { content: "谜面", note: "备注" }))
  assert.throws(() => draft.apply({ content: "新" }, { content: "过期" }))
  assert.deepEqual(draft.apply({ content: "新" }, { content: "谜面" }), { ...form, content: "新" })
})
