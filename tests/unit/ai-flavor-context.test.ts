import assert from "node:assert/strict"
import test from "node:test"
import { chapterContext } from "../../desktop/service/ai-flavor-context"
import { chapterGroups } from "../../desktop/service/ai-flavor-reading"
import { count, mergeReadings, rate, rewriteItems } from "../../src/lib/ai-flavor/core"

const f = (text:string) => ({field:"content",label:"正文",text})
const para = (start:string) => start + "小巷灯亮了。夜渐深。".repeat(22)
const story = [para("🍃他把折扇推回柜里。"),para("掌柜敲了一下算盘。"),para("他把折扇推回柜里。")].join("\r\n\r\n  ")
// Exercise the sparse protocol on a batch with more than 256 anchors.
const extra = ("\n"+para("小巷灯亮了。")).repeat(4)
const read = (reviews:unknown[]) => chapterContext([f(story+extra)])!.parse({reviews:[...reviews,...[4,5,6,7].map(keep)]})
const detail = {title:"固定收拍",reason:"每次停顿后都有一个收拾物件的动作。",hint:"保留一次。"}
const keep = (id:number) => ({id,keep:"收扇呼应上文"})
const mark = (id:number, ...targets:number[]) => ({id,targets,...detail})

test("T1 三组起启用整段对照，不混合字段，汉字多样性不足的两组短文沿用分句",()=>{
  const two = para("")+"\n"+para("")
  assert.equal(chapterGroups(two).length,2)
  assert.equal(chapterContext([f(two)]),null)
  assert.equal(chapterContext([f(story),{...f(two),field:"notes"}]),null)
  assert.equal(chapterGroups(story).length,3)
  assert.ok(chapterContext([f(story)]))
})

test("T1 自然段保留连续原文、引号和空白，长句、密集短行与表情不会拆坏或重号",()=>{
  for (const text of [story,"🍂风声很轻，门开了。\r\n\r\n  ".repeat(115),"夜。\n".repeat(2400),"🌧".repeat(2900),"石".repeat(7999)]) {
    const {prompt} = chapterContext([f(text)])!
    const groups = JSON.parse(prompt.split("\n").at(-1)!)[0].groups
    const ids = new Set<number>()
    for (const [i,g] of chapterGroups(text).entries()) {
      const units:[number|null,string][] = groups[i].units
      assert.equal(units.map(([,s])=>s).join(""),g.text)
      for(const [id,s] of units){
        assert.ok(s.isWellFormed())
        if(id==null)continue
        assert.equal(Math.floor(id/100),i+1)
        assert.ok(!ids.has(id))
        ids.add(id)
      }
    }
    if(text.includes("门开了"))assert.match(prompt,/🍂风声很轻，门开了。/)
  }
})

test("T2 不扩大到整组，不为参照片段重复计字，按原始偏移还原实际重复段落",()=>{
  const a = read([keep(3),{...mark(1,101),compare:201},keep(2)])
  assert.equal(a.issues.length,1)
  assert.equal(a.issues[0].quote,"🍃他把折扇推回柜里。")
  const scoped = [{...f(story),offset:11}]
  assert.equal(rate(scoped,mergeReadings(scoped,a.issues)).marked,count(a.issues[0].quote))
  const b = read([keep(1),mark(2,201),{...mark(3,301),compare:201}])
  assert.equal(b.issues.length,2)
  assert.equal(b.issues[1].start,story.lastIndexOf("他把折扇"))
  assert.ok(story.startsWith(b.issues[1].quote,b.issues[1].start))
})

test("T2 跨组只读参照必须另有实际内容，不能把参照当目标或伪造命中",()=>{
  for(const bad of [{compare:101},{compare:301},{compare:9999},{compare:102},{targets:[101,101]},{targets:[301]},{ref:101},{keep:"保留"}]){
    assert.throws(()=>read([{...mark(1,101),...bad},keep(2),keep(3)]))
  }
  const context=chapterContext([{...f(story+extra),before:"前文",after:"后文"}])!
  assert.throws(()=>context.parse({reviews:[{...mark(1,101),compare:0},...[2,3,4,5,6,7].map(keep)]}))
})
test("T2 跨组对照不把远处原文附带给改稿模型",()=>{
  const distant = "街口已经响过三遍梆子。"
  // The reference is outside the 300-character context of either selection.
  const text = [para("他把折扇推回柜里。"),para("掌柜敲了一下算盘。"),para("码头边的船已经走了。"),para(distant)].join("\n")+extra
  const scoped = [{...f(text),offset:0}]
  for (const target of [mark(1,101),{id:1,pattern:[101,143],...detail}]) {
    const {issues} = chapterContext([f(text)])!.parse({reviews:[{...target,compare:401},...[2,3,4,5,6,7,8].map(keep)]})
    const items = rewriteItems(scoped,mergeReadings(scoped,issues))
    assert.equal(items.length,1)
    assert.ok(!JSON.stringify(items).includes(distant))
    assert.match(items[0].reason,/第 4 组/)
  }
})
test("T3 记录存疑组数，合法保留和全组存疑分开，拒绝把旧式空对象当检测完成",()=>{
  const unsure=(id:number)=>({id,uncertain:"截取的对白缺少上句"})
  for(const n of [0,1,7]){
    const result=chapterContext([f(story+extra)])!.parse({reviews:[1,2,3,4,5,6,7].map(i=>i<=n?unsure(i):keep(i))})
    assert.deepEqual(result,{issues:[],reading:{groups:7,uncertain:n}})
  }
  assert.throws(()=>read([1,2,3].map(id=>({id}))))
})

test("T2 局部目标与贯穿整组的两处证据分开，不能靠相邻两句、单处或参照扩大范围",()=>{
  const pattern = (pair:number[],extra={})=>read([{id:1,pattern:pair,...detail,...extra},keep(2),keep(3)])
  const whole = pattern([101,143],{compare:201})
  assert.equal(whole.issues.length,1)
  assert.equal(whole.issues[0].quote,chapterGroups(story)[0].text)
  assert.equal(whole.issues[0].start,0)
  assert.match(whole.issues[0].reason,/他把折扇/)
  assert.match(whole.issues[0].reason,/夜渐深/)
  assert.equal(read([mark(1,101,143),keep(2),keep(3)]).issues.length,2)
  for (const pair of [[101],[101,102],[102,142],[143,101],[101,201],[101,143,144]]) {
    assert.throws(()=>pattern(pair))
  }
  assert.throws(()=>pattern([101,143],{targets:[101]}))
})

test("T3 组内没有可选证据时不能把模型的保留计为已排除",()=>{
  const fields=[f("夜。\n".repeat(400))]
  const context=chapterContext(fields)!
  const n=chapterGroups(fields[0].text).length
  const o=context.parse({reviews:Array.from({length:n},(_,i)=>keep(i+1))})
  assert.deepEqual(o.reading,{groups:n,uncertain:n})
  assert.deepEqual(o.issues,[])
})

const signal = (ref:number, type = "节拍") => [ref, type, "反复以递物动作中断对话"]
const signals = (id:number, ...entries:unknown[]) => ({ id, signals:entries })

test("B1 同组多个模式分开解释，保留未选单元、重复句和原文偏移", () => {
  const text = "🍂炉子的火快灭了。\r\n\r\n".repeat(300)
  const scoped = [{...f(text),offset:13}]
  const {issues} = chapterContext(scoped)!.parse({ reviews:[
    ...Array.from({length:9},(_,i)=>keep(i+3)), signals(2, signal(201)),
    signals(1,signal(101),[103,"解释","旁白重述了动作的含义"],signal(104),signal(105),signal(106)),
  ] })
  assert.equal(issues.length,6)
  assert.deepEqual(issues.map(x=>x.start),[0,2,3,4,5,27].map(i=>i*"🍂炉子的火快灭了。\r\n\r\n".length))
  assert.notEqual(issues[0].title,issues[1].title)
  assert.notEqual(issues[0].hint,issues[1].hint)
  assert.equal(issues[1].reason,"旁白重述了动作的含义")
  const hits = mergeReadings(scoped,issues)
  assert.equal(rate(scoped,hits).marked,6*count("🍂炉子的火快灭了。"))
  assert.deepEqual(rewriteItems(scoped,hits).map(x=>x.quote),Array(6).fill("🍂炉子的火快灭了。"))
})

test("B2 逐处证据拒绝无效、混合、乱序与重复标记", () => {
  const one = signals(1,signal(101))
  for(const row of [
    signals(1), signals(1,signal(101),signal(101,"解释")), signals(1,signal(102),signal(101)),
    signals(1,signal(201)), signals(1,signal(101.5)), signals(1,signal(101,"未知")),
    signals(1,[101,"节拍"," "]), signals(1,[101,"节拍","甲".repeat(1001)]),
    signals(1,[...signal(101),99]), {...one,keep:"保留"}, {...one,targets:[101],...detail},
    {...one,pattern:[101,143],...detail}, {...one,compare:201}, {...one,index:70},
  ]) assert.throws(()=>read([row,keep(2),keep(3)]))
})

test("B2 跨组展开后累计 256 条通过，多一条也不能截断或部分返回", () => {
  const ctx = chapterContext([f("炉子的火快灭了。\n".repeat(360))])!
  const groups = JSON.parse(ctx.prompt.split("\n").at(-1)!)[0].groups
  const attempt = (amount:number) => ctx.parse({reviews:groups.map((g:{id:number,units:[number,string][]})=>{
    if (g.id===1) return mark(1,101)
    const entries = g.units.filter(()=>--amount>0).map(([ref])=>signal(ref))
    return entries.length ? signals(g.id,...entries) : keep(g.id)
  })})
  assert.equal(attempt(256).issues.length,256)
  assert.throws(()=>attempt(257))
})

test("B5 逐项回执只数有效编号，须逐个解释，不能通过旧格式跳过整组", () => {
  const context = (n:number) => chapterContext([f("呀。\n🍂炉子的火快灭了。\n".repeat(n))])!
  const dense = context(256)
  const groups:{id:number;refs:number[];units:[number|null,string][]}[] = JSON.parse(dense.prompt.split("\n").at(-1)!)[0].groups
  const reviews = groups.map(({id,units})=>({ id, decisions:units.filter(([ref])=>ref!==null).map(([ref])=>[ref,"保留","对话的自然停顿"]) }))
  assert.deepEqual(groups.map(g=>g.refs),reviews.map(r=>r.decisions.map(d=>d[0])))
  assert.equal(reviews.flatMap(row=>row.decisions).length,256)
  assert.deepEqual(dense.parse({reviews}), {issues:[],reading:{groups:reviews.length,uncertain:0}})
  const uncertain = reviews.map(({id})=>({id,uncertain:"上下文缺失"}))
  assert.equal(dense.parse({reviews:uncertain}).reading.uncertain,reviews.length)
  const old = groups.map(g=>keep(g.id))
  assert.throws(()=>dense.parse({reviews:old}))
  const rest = reviews.slice(1)
  const [,second,...others] = reviews[0].decisions
  const first = (row:unknown) => dense.parse({reviews:[row,...rest]})
  for(const bad of [keep(1),mark(1,101),signals(1,signal(101)),{id:1,decisions:[second,...others]},
    ...[second,signal(201),[101,"保留"," "],[101,"保留"],[null,"保留","缺编号"]].map(b=>({id:1,decisions:[b,second,...others]}))]){
    assert.throws(()=>first(bad))
  }
  const result = first({id:1,decisions:[signal(101),second,signal(103,"解释"),...others.slice(1)]})
  assert.deepEqual(result.issues.map(x=>x.start),[3,3+"呀。\n🍂炉子的火快灭了。\n".length*2])
  const sparse = context(257)
  const rows = chapterGroups("呀。\n🍂炉子的火快灭了。\n".repeat(257)).map((_,i)=>keep(i+1))
  assert.deepEqual(sparse.parse({reviews:rows}).issues,[])
  assert.throws(()=>sparse.parse({reviews:[reviews[0],...rows.slice(1)]}))
})

function inputGroups(text:string){
  return JSON.parse(chapterContext([f(text)])!.prompt.split("\n").at(-1)!)[0].groups as {
    refs?:number[],checkLinks?:number[],checkUnity?:number[],units:[number|null,string,number?,number?,string?,number?,number?,string?][]
  }[]
}

test("P1 保留中等长度自然段，包含表情、重复行和空行时仍能逐段精确回填",()=>{
  for (const size of [96,97,160,161]){
    const paragraph = "🍂天亮了。"+"好".repeat(size-6)+"。"
    assert.equal(count(paragraph),size)
    const text = (paragraph+"\r\n\r\n").repeat(8)
    const groups = inputGroups(text)
    const units = groups.flatMap(g=>g.units).filter(([ref])=>ref!==null)
    if(size===161){
      assert.ok(units.every(([,raw])=>count(raw)<=96))
      continue
    }
    assert.equal(units.length,8)
    assert.ok(units.every(([,raw])=>raw.trim()===paragraph))
    const reviews = groups.map((g,i)=>({id:i+1,decisions:g.refs!.map(ref=>[ref,ref===units[4][0]?"节拍":"保留","叙事节拍对照"])}))
    const {issues} = chapterContext([f(text)])!.parse({reviews})
    assert.equal(issues.length,1)
    assert.equal(issues[0].quote,paragraph)
    assert.equal(issues[0].start,4*(paragraph.length+4))
  }
})

test("P2 保持原有密集模式，不能把全是无有效编号的短句拼成命中",()=>{
  const pair = "日".repeat(50)+"。"+"月".repeat(50)+"。\n"
  const body = (n:number)=>"山下起风了。\n".repeat(n)
  const sparse = inputGroups(pair+body(255))
  assert.ok(sparse.every(g=>g.refs===undefined))
  assert.equal(sparse.flatMap(g=>g.units).filter(([id])=>id!==null).length,257)
  const dense = inputGroups("呀。".repeat(51)+"\n"+body(256))
  assert.equal(dense.flatMap(g=>g.refs!).length,256)
  assert.equal(dense[0].units[0][0],null)
})

test("P3 分句和双字重复只取本段，不能跨标点、换行、上下文拼接",()=>{
  const text = "风声，雨声，风声。\n山，风。山风。\n".repeat(45)
  const {prompt} = chapterContext([{...f(text),before:"风声",after:"山风"}])!
  const groups = JSON.parse(prompt.split("\n").at(-1)!)[0].groups
  assert.deepEqual(groups[0].units[0].slice(2,4),[3,1])
  assert.deepEqual(groups[0].units[1].slice(2,4),[1,0])
  assert.match(prompt,/不能按段长/)
  assert.doesNotMatch(prompt,/百分之|%|朱雀|ContentAny/)
})

test("P5 段内回接次数不随邻段改变，重叠双字对只算一处",()=>{
  const sample="石板桥，石板桥。"
  for (const other of ["山高水长，林间起雾。","客人到了旅店的门口。"]){
    const body=(other+"\n"+sample+"\n").repeat(40)
    const ctx=chapterContext([f(body)])!
    const groups=inputGroups(body)
    const rows=groups.flatMap(g=>g.units).filter(([,raw])=>raw.trim()===sample)
    assert.equal(rows.length,40)
    for(const row of rows)assert.deepEqual(row.slice(2,4),[2,1])
    assert.match(ctx.prompt,/不代表最终标签|不是分类结果|不能直接决定标签/)
    const selected=rows[1][0]
    const reviews=groups.map((g,i)=>({id:i+1,decisions:g.refs!.map(n=>[n,n===selected?"节拍":"保留","重复节拍与停顿"])}))
    const result=ctx.parse({reviews})
    assert.deepEqual(result.issues.map(x=>[x.start,x.quote]),[[body.indexOf(sample,body.indexOf(sample)+1),sample]])
  }
  const sparse=inputGroups((sample+"\n").repeat(257))
  assert.ok(sparse.every(g=>g.refs===undefined && g.units.every(unit=>unit.length===2)))
})

test("Q1 核查方向只用可定位的中文材料，覆盖展开、回接和单项",()=>{
  const filler="One light remains at the station.\n".repeat(24)
  const sample=["路灯亮着，楼道很暗，楼上没人应门。","车站，车站，车站。","等人下车。"]
  const units=(rows:string[])=>inputGroups([...rows,"駅前広場に集まる。",filler].join("\n")).flatMap(g=>g.units)
  assert.equal(units(sample.slice(0,2))[0].length,2)
  const three=units(sample)
  assert.deepEqual(three.slice(0,3).map(r=>r.slice(2,5)),[[3,0,"展开"],[3,2,"回接"],[1,0,"核实单项"]])
  assert.equal(three[3].length,2)
  assert.equal(three[4].length,2)
})

test("Q2 复核段内与相邻原词，不能跨标点、邻段、批界拼词，重叠专名只算一处",()=>{
  const before="雨中经过石板桥。"
  const sample="走过石板桥，抬眼看远山，街灯亮了。"
  const text=[before,sample,"风过，远。山青。","灯下，街灯已亮。",sample,"远山入画。","车站有雨。\n".repeat(100)].join("\n")
  const units=inputGroups(text).flatMap(g=>g.units)
  assert.deepEqual(units[1].slice(5),[1,0])
  assert.deepEqual(units[4].slice(5),[2,0])
  const fields=[{...f(text),before:sample,after:sample}]
  const first=JSON.parse(chapterContext(fields)!.prompt.split("\n").at(-1)!)[0].groups[0].units[0]
  assert.deepEqual(first.slice(5),[1,0])
})

test("Q2 对话、统计方向和上文重复均不能代替模型判断",()=>{
  const sample="“你先走。”她拉上门，又回头看了一眼。"
  const text=(sample+"\n等车来。\n"+sample+"\n").repeat(20)
  const groups=inputGroups(text)
  assert.equal(groups[0].units[0][6],1)
  const reviews=groups.map((g,i)=>({id:i+1,decisions:g.refs!.map(n=>[n,n===102||n===103?"节拍":"保留","动作补写后用停顿收束"])}))
  const {issues}=chapterContext([f(text)])!.parse({reviews})
  assert.deepEqual(issues.map(x=>x.quote),["等车来。",sample])
  assert.equal(issues[1].start,text.indexOf(sample,1))
})

test("Q2 混合段以外文为主时不作中文统计，前后段的重合只按双字区间解释",()=>{
  const text=["The next train calls at 上海 station.","她在找石板。","小径通向石板桥。","板桥下的小船。","晨雾散了。\n".repeat(160)].join("\n")
  const groups=inputGroups(text)
  assert.equal(groups[0].units[0].length,2)
  assert.equal(groups[0].units[2][5],1)
  assert.match(chapterContext([f(text)])!.prompt,/双字.*区间/)
})

test("Q3 两类核查只引用本组可定位编号，唯一回执顺序仍取 refs",()=>{
  const text="车站，车站，车站。\nNo signal here.\n路灯亮着，楼道很暗，楼上没人应门。\n呀。\n等人下车。\n".repeat(28)
  const groups=inputGroups(text)
  for (const group of groups) {
    const links=group.checkLinks ?? [], unity=group.checkUnity ?? []
    const listed=[...links,...unity].sort((a,b)=>a-b)
    assert.deepEqual(listed,group.units.flatMap(([id,,,,focus])=>id&&focus?[id]:[]))
    for (const list of [links,unity])assert.deepEqual(list,group.refs!.filter(n=>list.includes(n)))
  }
  const first=groups[0]
  assert.ok(first.checkLinks!.includes(103))
  assert.ok(first.checkUnity!.includes(101))
  const ctx=chapterContext([f(text)])!
  const reviews=groups.map((g,i)=>({id:i+1,decisions:g.refs!.map(ref=>[ref,ref===101?"节拍":"保留","句式反复与停顿"])}))
  assert.deepEqual(ctx.parse({reviews}).issues.map(x=>x.quote),["车站，车站，车站。"])
  const byList=[...first.checkLinks!,...first.checkUnity!,...first.refs!.filter(n=>!first.checkLinks!.includes(n)&&!first.checkUnity!.includes(n))]
  reviews[0].decisions=byList.map(n=>[n,"保留","单一事实"])
  assert.throws(()=>ctx.parse({reviews}))
  for (const body of ["One example.\n".repeat(100),"城里路灯亮了。\n".repeat(257)]){
    assert.ok(inputGroups(body).every(g=>!g.checkUnity&&!g.checkLinks))
  }
})

test("Q2 只在本段有两处不同的复现时附复核问题，不能把相邻用词和同一专名当两处",()=>{
  const lines=[
    "石板桥，远山，溪水。",
    "石板桥，远山，溪水。",
    "石板桥，石板桥，石板桥。",
    "天边，水面，天。边。水，面。",
    "山路有风，水面有雨。又到山路，走近水面。",
  ]
  const text=(lines.join("\n")+"\n").repeat(16)
  const groups=inputGroups(text)
  const units=groups.flatMap(g=>g.units)
  for (const u of units.slice(0,4)) assert.equal(u[7],undefined)
  assert.equal(units[4][3],2)
  assert.match(units[4][7]!,/复述/)
  const reviews=groups.map((g,i)=>({id:i+1,decisions:g.refs!.map(n=>[n,n===units[4][0]?"转折":"保留","两处观察先后转折"])}))
  const out=chapterContext([f(text)])!.parse({reviews})
  assert.deepEqual(out.issues.map(i=>i.start),[text.indexOf(lines[4])])
})
