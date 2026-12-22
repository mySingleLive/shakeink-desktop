import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { relationshipSyncRequest, relationshipSyncResponse } from "../../src/lib/ai/relationship-sync"
import { directEvidence, evidenceLines, groundedChanges } from "../../src/lib/ai/relationship-sync-service"

const out = { name: "对手", description: "两人长期为对手。" }
const peer = { id: "p", name: "沈青", sets: [{ out }] }
const request = {
  kind: "relationshipSync",
  modelId: randomUUID(),
  authRevision: 1,
  effort: "low",
  selfId: "s",
  peers: [peer],
}
const proposal = { peer: 0, slot: 0, side: "out", name: "盟友", description: out.description, source: "人物资料" }

test("675 同步快照只接受一至四人、有效配置和有界关系，不接受自环或为未建档对象新建反向", () => {
  assert.deepEqual(relationshipSyncRequest.parse(request), request)
  assert.ok(
    relationshipSyncRequest.safeParse({
      ...request,
      effort: null,
      peers: [
        { ...peer, sets: [] },
        { ...peer, id: null, name: "未建档" },
      ],
    }).success
  )
  for (const patch of [
    { authRevision: 0 },
    { effort: undefined },
    { effort: "" },
    { modelId: "default" },
    { selfId: peer.id },
    { peers: [] },
    { peers: [peer, peer] },
    { peers: Array.from({ length: 5 }, (_, i) => ({ ...peer, id: String(i) })) },
    ...[
      { sets: [{}] },
      { id: null, sets: [] },
      { id: null, sets: [{ in: out }] },
      { bio: "不能夹带" },
      { sets: Array(51).fill({ out }) },
      { sets: [{ out: { ...out, description: "文".repeat(501) } }] },
    ].map((fields) => ({ peers: [{ ...peer, ...fields }] })),
  ])
    assert.equal(relationshipSyncRequest.safeParse({ ...request, ...patch }).success, false)
})

test("675 响应不接受多次改写同一行、无来源、无内容、编号越界和失败对象的改动", () => {
  assert.ok(relationshipSyncResponse.safeParse({ changes: [proposal], failed: [1] }).success)
  assert.ok(relationshipSyncResponse.safeParse({ changes: [proposal], failed: [1], partial: [0] }).success)
  for (const patch of [
    { failed: [0] },
    { failed: [1, 1] },
    { changes: [proposal, proposal] },
    { partial: [0, 0] },
    { partial: [1] },
    { partial: [0], failed: [0] },
    ...[
      { peer: 4 },
      { slot: -1 },
      { slot: 100 },
      { side: "both" },
      { name: "" },
      { source: " " },
      { description: " " },
      { name: "对方记录" },
      { name: "名称已经七个字" },
    ].map((fields) => ({ changes: [{ ...proposal, ...fields }] })),
  ])
    assert.equal(relationshipSyncResponse.safeParse({ changes: [proposal], failed: [], ...patch }).success, false)
})

const quote = "林晚和沈青从对手变为盟友，一同守城。"
const proof = { source: "第二卷 · 联盟", text: quote }
const answer = { slot: 0, side: "out", name: "盟友", description: "", evidence: 0, quote }
test("675 章节依据限同句且关系明确，不能只靠同章出现、名单或人物名重叠", () => {
  const lines = evidenceLines("林晚", "沈青", "林晚进城。沈青离开。\n林晚、沈青都出现了。\n" + quote)
  assert.deepEqual(lines, [quote])
  assert.deepEqual(evidenceLines("沈青", "沈青云", "沈青云收下第一名徒弟。"), [])
  assert.deepEqual(evidenceLines("林晚", "沈青", "林晚在山上，沈青站在河边。"), [])
  assert.deepEqual(evidenceLines("林晚", "沈青", "林晚保护孙吴，沈青站在河边。"), [])
  assert.deepEqual(evidenceLines("林晚", "沈青", "林晚晴与沈青是夫妻。", false, ["林晚晴"]), [])
  assert.deepEqual(evidenceLines("林晚", "沈青", "林晚劝沈青和孙吴成为朋友。", false, ["孙吴"]), [])
  assert.deepEqual(evidenceLines("林晚", "沈青", "林晚与沈青并不是盟友。"), [])
  assert.deepEqual(evidenceLines("林晚", "沈青", "师从沈青学习武艺。", true), ["师从沈青学习武艺。"])
})

test("675 日常称呼和明确职业关系可取证，单有职业或同场不能建边", () => {
  for (const role of [
    "哥哥",
    "妹妹",
    "亲姐姐",
    "爸爸",
    "妈妈",
    "女儿",
    "爷爷",
    "奶奶",
    "徒儿",
    "老师",
    "导师",
    "学生",
    "搭档",
    "上级",
    "下级",
  ]) {
    const line = "林晚是沈青的" + role + "。"
    assert.deepEqual(evidenceLines("林晚", "沈青", line), [line])
    const profile = "是沈青的" + role + "。"
    assert.deepEqual(evidenceLines("林晚", "沈青", profile, true), [profile])
  }
  const partners = "警察林晚和搭档沈青一起追查此案。"
  assert.deepEqual(evidenceLines("林晚", "沈青", partners), [partners])
  assert.deepEqual(evidenceLines("林晚", "沈青", "林晚和沈青都是警察。"), [])
})

test("675 引文完整仍要校验明确的身份及方向，不能把师徒关系写成配偶", () => {
  const quote = "老白是小满的师父。"
  const check = (name: string, side: string, description = quote) =>
    groundedChanges("小满", { id: "b", name: "老白", sets: [] }, 0, [{ source: "角色简介", text: quote }], {
      changes: [{ ...answer, name, quote, side, description }],
    })
  assert.equal(check("师父", "in")[0].name, "师父")
  assert.equal(check("徒儿", "out")[0].name, "徒儿")
  assert.equal(check("师父", "in", "小满是老白的徒弟。")[0].name, "师父")
  assert.throws(() => check("师父", "in", "小满是老白的师父。"))
  assert.throws(() => check("师父", "in", "老白是小满的徒弟。"))
  assert.throws(() => check("徒儿", "out", "老白是小满的师父，小满是老白的导师。"))
  for (const [name, side] of [
    ["师父", "out"],
    ["学生", "in"],
    ["配偶", "out"],
    ["同学", "in"],
  ]) {
    assert.throws(() => check(name, side))
  }
  assert.throws(() => check("师父", "in", "老白是小满的师父，也是小满的配偶。"))
})

test("675 纯改名保留介绍，正文出处取自服务端；无根据、重复、错号、错误方向和抄对面不得生效", () => {
  const check = (rows: unknown[]) => groundedChanges("林晚", peer, 2, [proof], { changes: rows })
  const [change] = check([answer])
  assert.deepEqual({ ...change, source: undefined }, { ...proposal, peer: 2, source: undefined })
  assert.ok(change.source.includes(proof.source))
  assert.deepEqual(check([]), [])
  const withSpace = { ...peer, sets: [{ out: { ...out, description: "  " + out.description + "\n" } }] }
  assert.equal(
    groundedChanges("林晚", withSpace, 2, [proof], {
      changes: [{ ...answer, description: out.description }],
    })[0].description,
    withSpace.sets[0].out.description
  )
  for (const bad of [
    [answer, answer],
    [{ ...answer, slot: 1 }],
    [{ ...answer, evidence: 1 }],
    [{ ...answer, side: "other" }],
    [{ ...answer, quote: "盟友" }],
    [{ ...answer, quote: "林晚与沈青结为夫妻。" }],
    [{ ...answer, name: "沈青" }],
    [{ ...answer, name: "未知" }],
    [{ ...answer, source: "伪造来源" }],
    [{ ...answer, side: "in", description: out.description }],
    [{ ...answer, name: "本方记录" }],
    [{ ...answer, description: "家乡世交，定下亲事。" }],
  ])
    assert.throws(() => check(bad))
  const fresh = { ...peer, sets: [] }
  assert.throws(() => groundedChanges("林晚", fresh, 0, [proof], { changes: [answer] }))
  assert.throws(() =>
    groundedChanges("林晚", fresh, 0, [proof], {
      changes: [
        { ...answer, description: quote },
        { ...answer, side: "in", description: quote },
      ],
    })
  )
  assert.throws(() =>
    groundedChanges("林晚", { ...peer, id: null }, 0, [proof], {
      changes: [{ ...answer, side: "in", description: quote }],
    })
  )
  assert.throws(() => groundedChanges("林晚", fresh, 0, [], { changes: [{ ...answer, description: quote }] }))
})

test("单句新资料不能直接把已有的父亲改成哥哥，保留旧关系供作者判断", () => {
  const person = { ...peer, sets: [{ out: { name: "父亲", description: "我是他父亲，自幼照顾他。" } }] }
  const fact = { source: "简介", text: "林晚是沈青的哥哥。" }
  assert.equal(directEvidence("林晚", person, [fact]), undefined)
  assert.throws(() =>
    groundedChanges("林晚", person, 0, [fact], {
      changes: [{ ...answer, name: "哥哥", quote: fact.text, description: fact.text }],
    })
  )
})

test("原生模型仅在一段关系有唯一明确依据时简化抽取，按主体保留方向且不凭别名补边", () => {
  const simple = (quote: string, sets = peer.sets) =>
    directEvidence("林晚", { ...peer, sets }, [{ source: "简介", text: quote }])
  assert.deepEqual(simple("林晚和沈青如今是盟友。"), { side: "out", role: "盟友" })
  assert.deepEqual(simple("沈青是林晚的师父。", []), { side: "in", role: "师父" })
  assert.deepEqual(simple("林晚是沈青的学生。", []), { side: "out", role: "学生" })
  assert.deepEqual(simple("沈青与林晚结为夫妻。", []), { side: "out", role: "夫妻" })
  assert.equal(simple("沈青是林晚的师父。", [...peer.sets, ...peer.sets]), undefined)
  assert.equal(simple("沈青和林晚是丈夫。"), undefined)
  const fact = { source: "简介", text: "沈青和林晚如今是盟友。" }
  assert.equal(directEvidence("林晚", peer, [fact, fact]), undefined)
  assert.equal(directEvidence("林晚", peer, [{ ...fact, slot: 0, side: "out" }]), undefined)
  assert.equal(directEvidence("林晚", { ...peer, sets: [{ out, in: out }] }, [fact]), undefined)
  assert.deepEqual(directEvidence("林晚", { ...peer, sets: [{ in: out }] }, [fact]), { side: "in", role: "盟友" })
  for (const quote of [
    "风闻沈青是林晚的师父。",
    "沈青不是林晚的师父。",
    "林晚和沈青如今是仇人的亲人。",
    "沈青曾帮助林晚。",
    "沈青是林晚的师父，实则是仇敌。",
  ])
    assert.equal(simple(quote), undefined)
})

test('693 交易和求助可以独立作为两个人的互动证据',()=>{
 for(const text of ['林舟和沈青交易。','林舟向沈青求助。'])assert.deepEqual(evidenceLines('林舟','沈青',text),[text])
})
