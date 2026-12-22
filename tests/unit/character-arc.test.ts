import test from "node:test"
import assert from "node:assert/strict"
import { arcLimitError, arcStagesForForm } from "../../src/components/content/character-arc/arc-form"
import { normalizeArcStages } from "../../src/lib/arc-stage"

const stage = { id: "s", name: "途中", description: "## 转折", isDebut: true }
const change = (section: string, field: string, value: unknown) => ({ section, field, value })

test("C2 弧线编辑载入合法结构，保留顺序、剧情来源、唯一首次出场和关系快照", () => {
  const data = [null, { ...stage, sources: [{key:"source", hash:"abc"}], changes: [
    change("ability", "abilities", "技能"),
    change("relation", "relationships", [{ target: "旧识", description: "**回忆**", characterId:"e" }]),
  ] }, { ...stage, id: "s2" }]
  const result = arcStagesForForm(data)
  assert.deepEqual(result, normalizeArcStages(data))
  assert.equal(arcLimitError(result), null)
  assert.equal(result[1].isDebut, false)
})

test("C2 弧线展示保留超限的 Markdown，修正后才能提交", () => {
  const long = "长".repeat(2100)
  const changes = [
    change("identity", "personality", long),
    change("psyche", "beliefs", {worldview: long}),
    change("relation", "relationships", [{target:"友", description:long, characterId:null}]),
  ]
  const result = arcStagesForForm([{ ...stage, description:long, changes }])
  assert.deepEqual(result[0].changes, changes)
  assert.equal(result[0].description, long)
  assert.match(arcLimitError(result)!, /阶段描述/)
  result[0].description = "短"
  assert.match(arcLimitError(result)!, /人物描述/)
  result[0].changes[0].value = long.slice(0, 2000)
  assert.match(arcLimitError(result)!, /世界观/)
  result[0].changes[1].value = {worldview: long.slice(0, 1000)}
  assert.match(arcLimitError(result)!, /关系介绍/)
  result[0].changes[2].value = [{target:"友", description: long.slice(0, 500), characterId:null}]
  assert.equal(arcLimitError(result), null)
})

test("C2 缺对象的快照不会被当成有效稿或丢失，空白待选行不报错", () => {
  const result = arcStagesForForm([{ ...stage, changes: [
    change("ability", "unknown", "无效"),
    change("relation", "relationships", [{ target:"", description:"尚未找到对应的人" }]),
  ] }])
  assert.match(arcLimitError(result)!, /关系对象/)
  result[0].changes = [{ section:"identity",field:"",value:"" }]
  assert.equal(arcLimitError(result), null)
})

test("C2 重复或截短后冲突的阶段 ID 互不连带，保留第一条原始 ID", () => {
  const id = "a".repeat(50)
  const stages = arcStagesForForm([stage, {...stage, name:"后续"}, {...stage, id:id+"x"}, {...stage, id:id+"y"}])
  assert.equal(stages[0].id, stage.id)
  assert.equal(stages[2].id, id)
  assert.equal(new Set(stages.map(s => s.id)).size, 4)
  assert.deepEqual(normalizeArcStages(stages), stages)
})
