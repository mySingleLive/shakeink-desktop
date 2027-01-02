import { test } from "node:test"
import assert from "node:assert/strict"
import { cardSchema, chapterSchema, chapterProjection, planningSchema } from "../../src/lib/planning/domain"
import { attachDrawMaterial, parseReferenceMaterial, referencePrompt, referenceSlots, shareDrawPlan } from "../../src/lib/services/draw-material"
import { firstDrawBrief, continuousBrief, composeNarration, spanAngle } from "../../src/lib/services/first-draw"

function setup(budgets: (number | null)[]) {
  const chapter = chapterSchema.parse({ id: "c", order: 0, line: "n", title: "本章", wordMin: 500, wordBudget: 1200 })
  const cards = budgets.map((wordBudget, order) => cardSchema.parse({
    id: String(order), order, line: "n", chapter: "c", title: "片段" + order, wordBudget,
    tellings: [{ id: "t" + order, narrator: "旁观者", reliability: "人物推测", intent: "只记录眼前发生的事",
      beats: [{ type: "动作", summary: "保留原句（最多400字）" }],
      refs: [{ line: "w", event: "e", reveal: "已经到达", withheld: "来意" }],
      materialRefs: [{ kind: "foreshadow", id: "f", role: "payoff", note: "兑现本章约定" }] }],
    jump: { kind: "回忆", destination: "从前", returnContext: true },
  }))
  const data = planningSchema.parse({ lines: [{ id: "n", name: "线", primary: true }], chapters: [chapter], cards })
  return { data, projection: chapterProjection(data, "c") }
}

test("757 · 仅阅读卡分担有效目标，保留多视角、跳转和资料", () => {
  const { data } = setup([300, 400])
  const first = data.cards[0]
  first.tellings.push({ ...first.tellings[0], id: "more", narrator: "第二人" })
  data.cards.push({ ...first, id: "parent", order: 0, wordBudget: null, tellings: [{ ...first.tellings[0], id: "p" }] })
  first.parent = "parent"
  const projection = chapterProjection(data, "c")
  const brief = firstDrawBrief(data, projection)
  assert.equal(brief.target, 600)
  assert.equal(brief.outline, projection.outline)
  assert.equal(brief.goals?.length, 2)
  assert.deepEqual(brief.beats, [2, 1])
  assert.match(brief.outline, /旁观者 · 人物推测[\s\S]*第二人/)
  assert.match(brief.outline, /回忆 .*从前.*返回原叙述/)
  assert.match(brief.outline, /伏笔 · 回收：兑现本章约定/)
})

test("757 · 临时档重新投影且不改作者资料和原规划", () => {
  const { data, projection } = setup([500, null, null])
  assert.equal(firstDrawBrief(data, projection, { min: 900, budget: 1600 }).target, 1250)
  const before = structuredClone(data)
  for (const budget of [600, 2400]) {
    const brief = firstDrawBrief(data, projection, { min: budget, budget })
    assert.equal(brief.target, budget)
    assert.deepEqual(brief.goals, [500, 350, 350].map(n => n * budget / 1200))
    assert.ok(brief.outline.includes(budget + "—" + budget))
    assert.doesNotMatch(brief.outline, /最多500字|上限不可超过1200/)
    assert.match(brief.outline, /保留原句（最多400字）/)
    assert.match(brief.outline, /已经到达[\s\S]*暂不披露.*来意/)
  }
  assert.deepEqual(data, before)
})

test("757 · 小额、固定额和舍入冲突，不给出矛盾的分卡参考", () => {
  for (const budgets of [[400,400,400], [null,1199,null], [null,140,null,313,null], [300,400]]) {
    const { data, projection } = setup(budgets)
    for (const budget of [1,2,3,5,7,9,15,19,37,99,101,798,1201]) {
      for (const min of [1, Math.ceil(budget / 2), budget]) {
        const brief = firstDrawBrief(data, projection, { min, budget })
        assert.equal(brief.target, Math.round((min + budget) / 2))
        assert.doesNotMatch(brief.outline + brief.instructions, /最多0字|NaN|Infinity|约0字/)
        const caps = Array.from(brief.outline.matchAll(/^## .*?最多(\d+)字/gm), m => Number(m[1]))
        if (caps.length) assert.equal(caps.reduce((a, b) => a + b), budget)
        assert.doesNotMatch(brief.instructions, /全卡参考/)
        assert.ok(brief.instructions.includes(`少于${min}字或超过${budget}字`))
        if (brief.goals) {
          assert.equal(brief.goals.reduce((a,b) => a+b), brief.target)
          assert.ok(brief.goals.every((n,i) => n > 0 && n <= caps[i]))
        }
      }
    }
  }
  const { data, projection } = setup([400,400,400])
  assert.equal(firstDrawBrief(data, projection, { min: 3, budget: 5 }).goals, null)
  const sparse = setup([null,1199,null])
  assert.equal(firstDrawBrief(sparse.data, sparse.projection).goals, null)
})

test("757 · 覆盖档先缩放再取整，未分配卡的微小份额不能丢失", () => {
  const { data, projection } = setup([null, 1199, null])
  const scaled = firstDrawBrief(data, projection, { min: 4800, budget: 4800 })
  const caps = Array.from(scaled.outline.matchAll(/^## .*?最多(\d+)字/gm), m => Number(m[1]))
  assert.deepEqual(caps, [2, 4796, 2])
  assert.deepEqual(scaled.goals, caps)
  const wide = setup([null])
  wide.projection.chapter.wordMin = 0
  assert.equal(firstDrawBrief(wide.data, wide.projection).target, 601)
})

test("757 · 只给有效的每段参考，作者数字保留，分卡总额限制可用上限", () => {
  const { data, projection } = setup([300, 400])
  projection.cards[0].tellings[0].beats = []
  const brief = firstDrawBrief(data, projection)
  assert.match(brief.instructions, /少于500字或超过700字/)
  assert.match(brief.instructions, /第1卡共约257字。第2卡1段共约343字，每段平均约343字/)
  assert.match(brief.outline, /保留原句（最多400字）/)
  const { data: original, projection: single } = setup([null])
  const telling = single.cards[0].tellings[0]
  telling.beats.push({ ...telling.beats[0] })
  const small = firstDrawBrief(original, single, { min: 1, budget: 1 })
  assert.doesNotMatch(small.instructions, /每段平均|全卡参考/)
  assert.match(small.instructions, /少于1字或超过1字/)
})

test("757 · 无法分卡时按全章目标，保留原档共用余量", () => {
  const { data, projection } = setup([null, 1199, null])
  const brief = firstDrawBrief(data, projection)
  assert.equal(brief.goals, null)
  assert.match(brief.instructions, /按全章目标/)
  assert.match(brief.instructions, /未指定上限的卡共用剩余1字/)
  assert.doesNotMatch(brief.instructions, /按卡片目标/)
  const scaled = firstDrawBrief(data, projection, { min: 4800, budget: 4800 })
  assert.doesNotMatch(scaled.instructions, /共用剩余1字/)
})


test("764 · 同一次讲述可连读，跳转、不同视角、原披露和明确复查均保留", () => {
  const { data } = setup([500, null])
  const t = data.cards[0].tellings[0]
  t.beats.push({ type: "事件", summary: "她又核了一回。" })
  data.cards[0].tellings.push({ ...t, id: "parallel", narrator: "他", intent: "各有心思", beats: [{ type: "动作", summary: "接过笔。" }] })
  const copy = structuredClone(data)
  const view = chapterProjection(data, "c")
  const range = { min: 600, budget: 900 }
  const plain = firstDrawBrief(data, view, range)
  const result = continuousBrief(data, view, range)!
  assert.equal(result.target, plain.target)
  assert.deepEqual(result.goals, plain.goals)
  assert.match(result.outline, /最多375字[\s\S]*原句（最多400字）[\s\S]*她又核了一回。[\s\S]*暂不披露.*来意[\s\S]*他 · 人物推测[\s\S]*接过笔。[\s\S]*回忆 .*从前.*返回原叙述/)
  assert.equal(result.outline.split("她又核了一回。").length, 2)
  assert.doesNotMatch(result.outline + result.instructions, /每拍一段|每段平均/)
  assert.match(result.instructions, /少于600字或超过900字/)
  assert.match(result.instructions, /第1卡共约313字。第2卡共约437字/)
  assert.match(result.outline, /伏笔 · 回收：兑现本章约定/)
  assert.deepEqual(data, copy)
  t.beats = []
  assert.equal(continuousBrief(data, chapterProjection(data, "c"), range), null)
})

test("764 · 连续叙述仍保留原材料和反馈，仅替换内置角度", () => {
  const vars = {
    theme: "作品题旨", style: "文风", settings: "设定", characters: "称谓", foreshadows: "线索",
    chapterOutline: "原章纲", previousSummary: "上回", feedback: "评审反馈", wordCount: "757",
  }
  const builtin = { key: "plot", label: "情节", hint: "默认要求" }
  const hint = "写作角度「情节」：默认要求\n原文补充"
  const text = composeNarration(vars, "字数口径", spanAngle(hint, builtin), "作者指示")
  for (const value of [...Object.values(vars), "字数口径", "前面做过的事", "原文补充", "作者指示", "参考案例", "能力", "非本章", "同一次观察"]) {
    assert.ok(text.includes(value), value)
  }
  assert.doesNotMatch(text, /默认要求/)
  assert.equal(spanAngle("作者说", builtin), "作者说")
  assert.equal(spanAngle(hint), hint)
})

test("764 · 一批只分析一次，角度资料有差异时共享授权但不交叉带入", async () => {
  let calls = 0
  const model = {}
  const ask = shareDrawPlan(async () => {
    calls++
    return { material: "建议", model }
  })
  const slots = referenceSlots(referenceScene().cards)
  const [a, b, c] = await Promise.all([ask("甲", slots), ask("乙", slots), ask("甲", slots)])
  assert.equal(a, c)
  assert.equal(a.material, "建议")
  assert.equal(b.material, "")
  assert.equal(b.model, model)
  assert.equal(calls, 1)
})

function sceneSlots() {
  const { data } = setup([400, 400])
  const first = data.cards[0].tellings[0]
  first.source = "甲的记录"
  first.character = "甲"
  first.beats = [
    { type: "动作", summary: "她把信翻了过来。" },
    { type: "感受", summary: "她没认出落款。" },
    { type: "分析", summary: "如果字迹没变，或许是旧识。" },
  ]
  first.refs = [{ line: "w", event: "e", source: first.source, reveal: "她只猜到了姓。", withheld: "寄信人的名字。" }]
  const other = data.cards[1].tellings[0]
  other.narrator = "乙本人"
  other.source = "乙的回忆"
  other.character = "乙"
  other.reliability = "角色有限事实"
  other.beats = [
    { type: "动作", summary: "他照约定又核了一遍。" },
    { type: "对话", summary: "他说没见过这个人。" },
  ]
  other.refs = [{ line: "w", event: "e2", source: other.source, reveal: "他认得笔迹。", withheld: "他的打算。" }]
  data.cards[0].tellings.push({ ...structuredClone(other), id: "single", beats: [{ type: "事件", summary: "次日启程。" }] })
  return { data, projection: chapterProjection(data, "c") }
}

function referenceScene() {
  const { data } = sceneSlots()
  const first = data.cards[0].tellings[0]
  first.refs.push(
    { ...first.refs[0], event: "different", reveal: "落款被折痕遮去一半。", withheld: "折信人的来历。" },
    { ...first.refs[0], event: "empty", reveal: "  ", withheld: "这一项不能交给分析。" },
    { ...first.refs[0], event: "mixed", reveal: "她又看了一回，仍只认得姓。", withheld: "将来的事。" },
  )
  return chapterProjection(data, "c")
}

test("764 · 逐条引用保留局部序号、原拍和来源，只把可披露内容交给分析", () => {
  const projection = referenceScene()
  const before = structuredClone(projection)
  const slots = referenceSlots(projection.cards)
  const prompt = referencePrompt(slots, ["甲稿", "乙稿", "丙稿"])
  assert.match(prompt, /^【批次取材】[\s\S]*先辨别原文有没有明确要求一场动作或对话[\s\S]*\[卡号,讲述号,引用号,建议\]/)
  for (const cue of ["0", "贯穿", "新发现", "指定动作", "混合", "复验", "来源", "共6行"]) assert.ok(prompt.includes(cue), cue)
  assert.doesNotMatch(prompt, /寄信人的名字|他的打算|折信人的来历|这一项不能交给分析|将来的事|兑现本章约定|withheld/)
  const rows = JSON.parse(prompt.split("讲述清单\n").at(-1)!)
  assert.deepEqual(rows.map((s: {card: number; telling: number}) => [s.card, s.telling]), [[1, 1], [1, 2], [2, 1]])
  for (const row of rows) {
    const telling = projection.cards[row.card - 1].tellings[row.telling - 1]
    assert.deepEqual(row.types, telling.beats.map(b => b.type))
    assert.deepEqual(row.beats, telling.beats.map(b => b.summary))
    assert.equal(row.intent, telling.intent)
    assert.equal(row.narrator, telling.narrator)
    assert.equal(row.source, telling.source)
    assert.equal(row.character, telling.character)
    assert.equal(row.reliability, telling.reliability)
    assert.deepEqual(row.refs, telling.refs.map((r, i) => ({
      index: i + 1, source: r.source, character: telling.character, reliability: telling.reliability,
      reveal: r.reveal, blankOnly: !r.reveal.trim(),
    })))
  }
  assert.deepEqual(projection, before)
})

const refTable = [[1,1,1,2], [1,1,2,1], [1,1,3,0], [1,1,4,0], [1,2,1,0], [2,1,1,3]]

test("764 · 三稿只用原坐标和非零枚举。空项保留原状，超预算不附加", () => {
  const slots = referenceSlots(referenceScene().cards)
  const hints = parseReferenceMaterial(JSON.stringify(refTable), "stop", slots)
  const lines = "1.1 引用1·新发现\n1.1 引用2·贯穿\n2.1 引用1·指定动作"
  assert.equal(hints, lines)
  const text = attachDrawMaterial("原作者材料", hints, 10000)
  assert.ok(text.startsWith("【取材记录】\n" + lines + "\n【使用约定】"))
  for (const cue of ["原作者材料", "依据", "事实", "时点", "来源", "复验", "按序", "作者", "混合", "所知"]) assert.ok(text.includes(cue), cue)
  assert.equal(attachDrawMaterial("原作者材料", hints, 1), "原作者材料")
  assert.equal(attachDrawMaterial("原作者材料", "", 10000), "原作者材料")
  assert.equal(parseReferenceMaterial(JSON.stringify(refTable.map(([a,b,c]) => [a,b,c,0])), "stop", slots), "")
  const noRefs = referenceScene()
  noRefs.cards[0].tellings[0].refs = []
  const sparse = referenceSlots(noRefs.cards)
  assert.equal(parseReferenceMaterial("[[1,2,1,2],[2,1,1,3]]", "stop", sparse), "1.2 引用1·新发现\n2.1 引用1·指定动作")
})

test("764 · 多卡同号引用的错位、漏项、重复、非法或截断整表弃用，禁止注入文本", () => {
  const slots = referenceSlots(referenceScene().cards)
  const parse = (s: string, finish: string | undefined) => parseReferenceMaterial(s, finish, slots)
  const [a,b,c,d,e,f] = refTable
  for (const rows of [
    [f,b,c,d,e,a], [a,b,c,d,f,e], [a,c,b,d,e,f], [a,b,c,d,e,a], [a,b,b,d,e,f],
    [a,b,d,e,f], [a,b,c,d,e], [...refTable, f], [a,b,[1,1,3,3],d,e,f],
    ...[[2,1,1,4], [2,1,1,-1], [2,1,0,1], [2,2,1,1], [3,1,1,1], [2,1,1], [2,1,1,2,1],
      ["2",1,1,3], [2,"1",1,3], [2,1,"1",3], [2,1,1,"3"], [2,1,1,true], [2,1,1,[1]],
      [2,1,1,"伪造文字"], null].map(last => [a,b,c,d,e,last]),
  ]) assert.equal(parse(JSON.stringify(rows), "stop"), "", JSON.stringify(rows))
  const ok = JSON.stringify(refTable)
  for (const bad of [ok.slice(0,-1), ok + "尾注", "说明" + ok, ok.replace("2]", "2.00000000000000001]"),
    ok.replace("2]", "2e0]"), ok.replace("0]", "-0]"), " ".repeat(10001) + ok]) {
    assert.equal(parse(bad, "stop"), "")
  }
  for (const finish of [undefined, "length", "error", "abort"]) assert.equal(parse(ok, finish), "")
})

test("764 · 讲述内来源、角色或可信度冲突时整次讲述不加建议，仍保留全部原资料", () => {
  for (const change of [{source: "异处的记载"}, {source: " "}, {character: null}, {character: "另一个人"}, {reliability: "客观事实" as const}]) {
    const projection = referenceScene()
    Object.assign(projection.cards[0].tellings[0].refs[1], change)
    const slots = referenceSlots(projection.cards)
    assert.ok(slots[0].refs.every(ref => ref.blankOnly))
    const safe = refTable.map(([a,b,c,v]) => [a,b,c,a === 1 ? 0 : v])
    assert.equal(parseReferenceMaterial(JSON.stringify(safe), "stop", slots), "2.1 引用1·指定动作")
    assert.equal(parseReferenceMaterial(JSON.stringify(refTable), "stop", slots), "")
  }
})
