import test from "node:test"
import assert from "node:assert/strict"
import type { CharacterRecord } from "../../src/components/content/types"
import {
  entriesFor, groupsFor, labelsFor, planEdit, type Change, type Library,
} from "../../src/components/content/character-relations/model"
import { journalCurrent, planSync, syncTargets } from "../../src/components/content/character-relations/sync-plan"

const names = { a: "顾明", b: "任简", c: "林竹", d: "李晴" }
type Person = keyof typeof names
const person = (id: Person, relationships: unknown = []) =>
  ({ id, name: names[id], novelId: "n", version: 1, relationships }) as CharacterRecord
const label = (name: string, description: string) => ({ name, description })
const link = (id: Person, name: string, description: string, pair?: string) =>
  ({ name, item: { target: names[id], characterId: id, description }, pair })
type State = { people: CharacterRecord[]; library: Library }
function fixture(rows: Partial<Record<Person, ReturnType<typeof link>[]>> = {}): State {
  return {
    people: (Object.keys(names) as Person[]).map(id => person(id, rows[id]?.map(r => r.item))),
    library: Object.fromEntries(Object.entries(rows).map(([id, items]) => [id, labelsFor(items)])),
  }
}
function apply({ people, library }: State, plan: Change[]): State {
  return {
    people: people.map(p => {
      const change = plan.find(c => c.owner.id === p.id)
      return change ? { ...p, relationships: change.items } : p
    }),
    library: { ...library, ...Object.fromEntries(plan.map(c => [c.owner.id, c.labels])) },
  }
}
const target = (s: State, id: Person) => ({ name: names[id], person: s.people.find(p => p.id === id)! })
const group = (s: State, from: Person, to: Person) => groupsFor(from, s.people, s.library).find(g => g.key === to)
const entries = (s: State, id: Person) => entriesFor(target(s, id).person, s.library)
const jobs = (s: State) => syncTargets(s.people[0], s.people, groupsFor("a", s.people, s.library)).jobs
function edit(s: State, id: Person, name: string, description: string) {
  return apply(s, planEdit(s.people[0], target(s, id), s.library, { out: label(name, description) }, {}, s.people))
}

test("693 编辑时合并同目标近义，保留双方介绍、不同层及未改动的其他目标", () => {
  const s = fixture({a:[link("b", "好友", "相识于渡口"),link("b", "老师", "传授心法"),link("d", "被利用", "旧记录")]})
  const next = edit(s, "b", "朋友", "共渡劫难")
  const rows = entries(next, "a")
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map(e => e.name), ["好友", "老师", "被利用"])
  assert.match(rows[0].item.description, /相识于渡口/)
  assert.match(rows[0].item.description, /共渡劫难/)
  assert.equal(entries(next, "d").length, 0)
  assert.deepEqual(edit(next, "b", "好友", "共渡劫难"), next)
})

test("693 手工保存动作、被动反转、反向去重与可辨身份", () => {
  let s = edit(fixture(), "b", "求助对象", "顾明请任简指路")
  s = edit(s, "b", "利用对象", "顾明利用任简")
  s = edit(s, "b", "被利用", "任简利用顾明")
  assert.deepEqual(entries(s,"a").map(e => e.name),["求助","利用"])
  assert.deepEqual(entries(s,"b").map(e => [e.name,e.item.target,e.item.characterId]),[["利用","顾明","a"]])
  assert.equal(group(s,"a","b")?.rows.find(r => r.label === "利用")?.dir, "both")
  const plan = planEdit(s.people[0],target(s,"b"),s.library,{in:label("利用","此前借用顾明的令牌")},{},s.people)
  const next = apply(s,plan)
  assert.equal(entries(next,"b").length,1)
  assert.match(entries(next,"b")[0].item.description,/令牌/)
})

test("693 组内同僚补齐在同一批完成，交易另列，删除后不自行重建", () => {
  const s = fixture({
    a:[link("b","同僚","同殿当值","ab")],
    b:[link("a","同僚","同殿当值","ab"), link("c","交易","购买灵药","bc")],
    c:[link("b","交易","出售灵药","bc")],
  })
  const plan = planEdit(s.people[0],target(s,"c"),s.library,
    {out:label("同事","同殿当值"),in:label("同僚","同殿当值")}, {},s.people)
  const next = apply(s,plan)
  assert.deepEqual(group(next,"b","c")?.rows.map(r=>[r.label,r.dir]),[["交易","both"],["同僚","both"]])
  assert.equal(group(next,"a","c")?.rows[0].dir,"both")
  assert.equal(group(next,"a","c")?.rows[0].label,"同僚")
  assert.equal(group(next,"a","d"),undefined)
  const g = group(next,"b","c")!
  const remove = planEdit(next.people[1],g,next.library,{},g.sets[1],next.people)
  assert.deepEqual(group(apply(next,remove),"b","c")?.rows.map(r=>r.label),["交易"])
})

test("693 手工修改按归一后的记录数检查上限，目标档案已满时不改任一方", () => {
  const old = [link("b","好友","甲乙旧识"),...Array.from({length:49},(_,i)=>link("d","","其他"+i))]
  const s = fixture({a:old})
  assert.equal(entries(edit(s,"b","朋友","曾经共事"),"a").length,50)
  assert.throws(()=>edit(s,"b","老师","传授心法"),/50/)
  const t = fixture({b:old.map(e=>({...e,item:{...e.item,target:names.c,characterId:"c"}}))})
  assert.throws(()=>edit(t,"b","被利用","任简利用顾明"),/50/)
  assert.deepEqual(entries(t,"a"),[])
})

test("693 同步含迁移和组内补边时撤销、重做及版本防冲突覆盖所有关联档案", () => {
  const s = fixture({
    a:[link("b","同门","同拜剑宗","ab"),link("d","","李晴利用顾明")],
    b:[link("a","同门","同拜剑宗","ab"),link("c","交易","买灵药")],
  })
  const j = jobs(s), d = j.findIndex(x=>x.key==="d"), c = j.findIndex(x=>x.key==="c")
  const changes = planSync(s.people,s.library,undefined,j,[
    {peer:d,slot:0,side:"out",name:"被利用",description:"李晴利用顾明",source:"旧记录"},
    {peer:c,slot:0,side:"out",name:"同门",description:"同拜剑宗",source:"正文"},
    {peer:c,slot:0,side:"in",name:"同门",description:"同拜剑宗",source:"正文"},
  ])
  const next = apply(s,changes.plan)
  assert.equal(group(next,"a","d")?.rows[0].dir,"in")
  assert.equal(group(next,"a","d")?.rows[0].label,"利用")
  assert.deepEqual(group(next,"b","c")?.rows.map(r=>r.label),["交易","同门"])
  assert.ok(journalCurrent(changes.journal,next.people,next.library))
  const stale = next.people.map(p=>p.id==="b"?{...p,version:2}:p)
  assert.throws(()=>planSync(stale,next.library,changes.journal,[],[],{}),/变化/)
  const undo = planSync(next.people,next.library,changes.journal,[],[],{})
  const undone = apply(next,undo.plan)
  assert.deepEqual(undone.people,s.people)
  assert.deepEqual(entries(undone,"a"),entries(s,"a"))
  const redo = planSync(undone.people,undone.library,undo.journal,[],[],{})
  const restored = apply(undone,redo.plan)
  assert.deepEqual(restored.people,next.people)
  assert.deepEqual(group(restored,"b","c")?.rows.map(r=>r.label),["交易","同门"])
})

test("693 同一群体新旧同事及同僚同名显示，不改写未编辑的原记录", () => {
  const s = fixture({a:[link("b","同事","同在药堂")],b:[link("a","同事","共同值夜")]})
  const next = edit(s, "c", "同僚", "同在药堂")
  assert.equal(entries(next, "a")[0].name, "同事")
  assert.deepEqual(group(next, "a", "b")?.rows.map(r=>[r.label,r.dir]), [["同僚","both"]])
  assert.deepEqual(group(next, "b", "a")?.rows.map(r=>[r.label,r.dir]), [["同僚","both"]])
})

test("693 同步压缩重复记录后重试其他人物仍写原槽位，逐项撤销不误删其他关系", () => {
  const s = fixture({a:[link("b","好友","立契"),link("b","","同路"),link("c","","求取丹药")]})
  const before = jobs(s)
  const first = planSync(s.people,s.library,undefined,before,[
    {peer:before.findIndex(j=>j.key==="b"),slot:1,side:"out",name:"朋友",description:"同路",source:"证据"},
  ])
  const one = apply(s,first.plan)
  assert.equal(entries(one,"a").length,2)
  const after = jobs(one)
  const second = planSync(one.people,one.library,first.journal,after,[
    {peer:after.findIndex(j=>j.key==="c"),slot:0,side:"out",name:"求助对象",description:"求取丹药",source:"证据"},
  ])
  const two = apply(one,second.plan)
  assert.deepEqual(entries(two,"a").map(e=>[e.item.characterId,e.name]),[["b","好友"],["c","求助"]])
  const undo = planSync(two.people,two.library,second.journal,[],[],{index:0})
  const final = apply(two,undo.plan)
  assert.deepEqual(entries(final,"a").map(e=>[e.item.characterId,e.name]),[["b","好友"],["b",""],["c","求助"]])
})

test("693 批次提交后仅调整已确认快照中的下标与事务版本，不吸收手工修改或新对象", async () => {
  const { rebaseSyncQueue } = await import("../../src/components/content/character-relations/sync-plan")
  const s = fixture({a:[link("b","好友","立契"),link("b","","同路"),link("c","同门","同拜剑宗")]})
  const all = jobs(s)
  const baseline = new Map(all.map(j => [j.key,j.stamp]))
  const pending = all.filter(j => j.key === "c")
  const {plan,journal} = planSync(s.people,s.library,undefined,all,[
    {peer:all.findIndex(j=>j.key==="b"),slot:1,side:"out",name:"朋友",description:"同路",source:"原文"},
    {peer:all.findIndex(j=>j.key==="d"),slot:0,side:"out",name:"同门",description:"同拜剑宗",source:"原文"},
  ])
  const next = apply(s,plan)
  for(const change of plan){
    const owner = target(next,change.owner.id as Person).person
    owner.version++
    journal.base.get(owner.id)!.version=owner.version
  }
  const actual = jobs(next).find(j=>j.key==="c")!
  assert.notEqual(actual.stamp,pending[0].stamp)
  assert.equal(journal.base.get("c")!.version,2)
  const rebased = rebaseSyncQueue(pending,baseline,s.people,s.library,plan,journal)
  assert.equal(rebased.length,1)
  assert.deepEqual(rebased[0].peer,pending[0].peer)
  assert.equal(rebased[0].stamp,actual.stamp)
  const tampered = structuredClone(plan)
  tampered.find(c=>c.owner.id==="a")!.items.find(r=>r.characterId==="c")!.description="作者刚改过"
  assert.equal(rebaseSyncQueue(pending,baseline,s.people,s.library,tampered,journal)[0].stamp,pending[0].stamp)
  assert.equal(rebaseSyncQueue(pending,new Map(),s.people,s.library,plan,journal)[0].stamp,pending[0].stamp)
})

test("693 实际保存与撤销保留交错的第三方顺序，不把手改一起提交", async () => {
  const { persistedPlan } = await import("../../src/components/content/character-relations/sync-save")
  const fixtureRows = (desc: string) => fixture({a:[
    link("b","好友","立契"),link("b","","同路"),link("c","交易",desc),link("b","老师","授法"),
  ]})
  const saved = fixtureRows("采药")
  for (const draft of [saved,fixtureRows("手写待发送")]) {
    const all = jobs(draft)
    const result = planSync(draft.people,draft.library,undefined,all,[
      {peer:0,slot:1,side:"out",name:"朋友",description:"同路",source:"证据"},
    ])
    const change = persistedPlan(result.plan[0],saved.people[0],draft.library,saved.library)
    const actual = apply(saved,[change])
    assert.deepEqual(entries(actual,"a").map(e=>e.name),["好友","交易","老师"])
    assert.equal(entries(actual,"a")[1].item.description,"采药")
    const visible = draft===saved ? actual : apply(draft,result.plan)
    assert.ok(journalCurrent(result.journal,visible.people,visible.library))
    const undo = planSync(visible.people,visible.library,result.journal,[],[],{})
    const restored = persistedPlan(undo.plan[0],actual.people[0],visible.library,actual.library)
    assert.deepEqual(restored.items,saved.people[0].relationships)
  }
})

test("693 同步建议将同门同僚和交易相互替换时保留原层，已有交易会合并", () => {
  for(const [old,next] of [["同僚","交易对象"],["交易","同事"],["同门","交易"],["交易","同门"]]){
    const s = fixture({a:[link("b",old,"原介绍")]})
    const out = planSync(s.people,s.library,undefined,jobs(s),[
      {peer:0,slot:0,side:"out",name:next,description:"新事实",source:"原文"},
    ])
    const after = apply(s,out.plan)
    assert.deepEqual(entries(after,"a").map(e=>[e.name,e.item.description]),[[old,"原介绍"],[next==="交易对象"?"交易":next,"新事实"]])
    const undo=planSync(after.people,after.library,out.journal,[],[],{})
    assert.deepEqual(apply(after,undo.plan).people,s.people)
  }
  const s = fixture({a:[link("b","同僚","药堂"),link("b","交易","买药")]})
  const out = planSync(s.people,s.library,undefined,jobs(s),[
    {peer:0,slot:0,side:"out",name:"交易对象",description:"卖剑",source:"记录"},
  ])
  const after = apply(s,out.plan)
  assert.deepEqual(entries(after,"a").map(e=>e.name),["同僚","交易"])
  assert.match(entries(after,"a")[1].item.description,/买药/)
  assert.match(entries(after,"a")[1].item.description,/卖剑/)
})

test("693 自由姓名仅对唯一且已建档的角色反转，重名不猜", () => {
  const s=fixture()
  const link={name:names.b}
  const draft={out:label("被利用","任简利用顾明")}
  const next=apply(s,planEdit(s.people[0],link,s.library,draft,{},s.people))
  assert.equal(group(next,"a","b")?.rows[0].dir,"in")
  const others=[...s.people,{...person("d"),id:"e",name:names.b}]
  const plan=planEdit(s.people[0],link,s.library,draft,{},others)
  assert.equal(plan.length,1)
  assert.equal(plan[0].owner.id,"a")
  assert.equal(Object.values(plan[0].labels)[0].name,"被利用")
})
