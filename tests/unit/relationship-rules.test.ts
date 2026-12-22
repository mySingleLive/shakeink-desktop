import assert from 'node:assert/strict'
import test from 'node:test'
import {normalizeRelationNetwork as normalize, relationshipRule, groupDescription, type RelationPerson, type RelationRow} from '../../src/lib/relationship-rules'
const row=(target:string,name:string,description=name,id:string|null=target):RelationRow=>({name,item:{target,description,characterId:id}})
const p=(id:string,...rows:RelationRow[]):RelationPerson=>({id,name:id,rows})
const names=(r:Map<string,RelationRow[]>,id:string)=>r.get(id)!.map(e=>e.item.target+'/'+e.name)

test('693 normalize actor verbs, leave identities, collapse one direction without eating the other',()=>{
 for(const [input,expected] of Object.entries({'利用对象':'利用','求助对象':'求助','求助者':'求助','交易伙伴':'交易','调查者':'调查','老师':'老师','师父':'师父','同僚':'同僚','恋爱对象':'恋爱对象'}))
  assert.deepEqual(relationshipRule(input),{name:expected,reverse:false})
 const list=[p('甲',row('乙','朋友','曾相识'),row('乙','好友','相互照应'),row('乙','利用对象','甲借乙过关'),row('乙','老师')),p('乙',row('甲','被利用','乙被蒙骗'),row('甲','利用'))]
 const snapshot=structuredClone(list),out=normalize(list)
 assert.deepEqual(list,snapshot)
 assert.deepEqual(names(out,'甲'),['乙/好友','乙/利用','乙/老师'])
 assert.deepEqual(names(out,'乙'),['甲/利用'])
 for(const text of ['曾相识','相互照应','甲借乙过关','乙被蒙骗'])assert.ok(JSON.stringify(out.get('甲')).includes(text))
})
test('693 reverse actual owner and ID using a unique alias, preserve a pair and never guess missing or locked identities',()=>{
 const a=p('甲',{...row('小乙','被利用者','借道',null),pair:'key'}),b={...p('乙'),aliases:['小乙']}
 const rows=normalize([a,b])
 assert.deepEqual(rows.get('甲'),[])
 assert.deepEqual(rows.get('乙'),[{...row('甲','利用','借道'),pair:'key'}])
 for(const list of [[a,b,{...p('丙'),aliases:['小乙']}],[a,{...b,locked:true}],[a],[p('甲',row('乙','被利用','历史','gone')),b]]){
   const out=normalize(list)
   for(const person of list)assert.deepEqual(out.get(person.id),person.rows)
 }
})
test('693 close only an explicit group, preserve an independent transaction and stay idempotent even on overlapping groups',()=>{
 const list=[p('甲',row('乙','同僚'),row('丙','同事')),p('乙',row('丙','交易对象')),p('丙',row('乙','交易'),row('丁','同僚')),p('丁')]
 const out=normalize(list)
 assert.deepEqual(names(out,'甲'),['乙/同僚','丙/同僚','丁/同僚'])
 assert.deepEqual(names(out,'乙'),['丙/交易','丙/同僚'])
 assert.ok(names(out,'丙').includes('乙/同僚'))
 assert.equal(out.get('乙')![1].item.description,groupDescription('甲','同僚'))
 assert.deepEqual(normalize(list.map(i=>({...i,rows:out.get(i.id)!}))),out)
 assert.ok(!names(out,'乙').includes('丁/同僚'))
})
test('693 no inferred friendships, different workplaces, self edges or cross-scope edits',()=>{
 for(const label of ['朋友','老师','师父','同僚']){
  const list=[p('甲',row('乙',label,'曾在东山书院共事'),row('丙',label,'后在南河书院共事')),p('乙'),p('丙')]
  assert.deepEqual(normalize(list).get('乙'),[])
 }
 const list=[p('甲',row('乙','同门'),row('丙','同门'),row('丁','利用对象')),p('乙'),p('丙'),p('丁',row('甲','被利用'))]
 const out=normalize(list,new Set(['甲']),new Set(['乙']))
 assert.deepEqual(names(out,'乙'),['丙/同门'])
 assert.ok(names(out,'甲').includes('丁/利用对象'))
 assert.deepEqual(out.get('丁'),list[3].rows)
})
test('693 enforce capacity atomically, preserve distinct identities, no truncation',()=>{
 const full=p('乙',...Array.from({length:50},(_,i)=>row('人'+i,'老师')))
 const r=normalize([p('甲',row('乙','同僚'),row('丙','同僚')),full,p('丙')])
 assert.equal(r.get('乙')?.length,50)
 assert.equal(r.get('丙')?.length,0)
 const same=normalize([p('甲',row('同名','朋友','事一','1'),row('同名','好友','事二','2')),{...p('1'),name:'同名'},{...p('2'),name:'同名'}])
 assert.equal(same.get('甲')?.length,2)
 assert.throws(()=>normalize([p('甲',row('乙','朋友','大'.repeat(360)),row('乙','好友','小'.repeat(250))),p('乙')]),/500/)
})
test('693: capacity includes queued reversals, title aliases collapse, same workplace language remains compatible',()=>{
 const full=(id:string,n:number)=>p(id,...Array.from({length:n},(_,i)=>row('人'+i,'老师')))
 const list=[p('丙',row('甲','被利用')),p('甲',...full('甲',49).rows,row('乙','被利用')),full('乙',50)]
 const result=normalize(list,undefined,undefined,'retain')
 assert.ok([...result.values()].every(rows=>rows.length<=50))
 assert.equal([...result.values()].flat().length,101)
 const rows=normalize([p('甲',row('乙','救援者'),row('乙','救助者'),row('乙','营救者')),p('乙',row('甲','获救者'))])
 assert.deepEqual(names(rows,'甲'),['乙/救助'])
 const org=normalize([p('甲',row('乙','同僚','在南河书院共事'),row('丙','同僚','同在南河书院任职')),p('乙'),p('丙')])
 assert.deepEqual(names(org,'乙'),['丙/同僚'])
})
test('693: interactive editor cannot treat a free alias or an approximated name as authority to update a peer',()=>{
 const a=p('甲',row('阿舟','被利用','历史',null),row('阿舟','同僚','旧',null),row('丙','同僚'))
 const b={...p('乙'),aliases:['阿舟']}
 const results=normalize([a,b,p('丙')],new Set(['甲']))
 assert.deepEqual(results.get('乙'),[])
 assert.deepEqual(results.get('甲'),a.rows)
})
test('693: explicitly different institutions cannot introduce a shared role',()=>{
 for(const [label,left,right] of [['同门','甲与乙同拜东山剑宗','甲与丙后来同拜南河剑宗'],['同僚','甲和乙是东山书院同僚','甲和丙是南河书院同僚']]){
  assert.deepEqual(normalize([p('甲',row('乙',label,left),row('丙',label,right)),p('乙'),p('丙')]).get('乙'),[])
 }
})
test('693: support passive actions outside the initial vocabulary without relabelling noun roles',()=>{
 for(const [input,verb] of Object.entries({被杀:'杀害',被围捕:'围捕',被取用:'取用',被查:'调查',被骗者:'欺骗',被送赠:'赠予',被赠:'赠予',被制服:'制服',被引述者:'引述',被调侃:'调侃',被开除:'开除',被审讯者:'审讯',被指点者:'指点'}))
  assert.deepEqual(relationshipRule(input),{name:verb,reverse:true})
 for(const input of ['被告','被告人','老师','妻子','师兄','药师','师门长老'])assert.deepEqual(relationshipRule(input),{name:input,reverse:false})
 for(const [input,verb] of Object.entries({宣讲对象:'宣讲',施救对象:'救助',引荐者:'引荐',利用对象:'利用',求助对象:'求助'}))
  assert.deepEqual(relationshipRule(input),{name:verb,reverse:false})
})

test('693 group equivalent actions and common passive variants without confusing legal roles or coercion',()=>{
 const a=p('甲',...['杀','杀害','照管','看顾','照看','调查','追查','对抗','对抗对象','求援','求助'].map(label=>row('乙',label)))
 const b=p('乙',...['受委托','受骗者','受雇','受助','受其求援','受盘问'].map(label=>row('甲',label)))
 const out=normalize([a,b])
 assert.deepEqual(names(out,'甲'),['乙/杀害','乙/照顾','乙/调查','乙/对抗','乙/求助','乙/委托','乙/欺骗','乙/雇佣','乙/帮助','乙/盘问'])
 assert.deepEqual(names(out,'乙'),[])
 for(const label of ['被告方','受托人代表','被迫放手','被动防御','被告人'])assert.deepEqual(relationshipRule(label),{name:label,reverse:false})
 for(const label of ['联络','报案','盘查','检验','检查','尸检','复仇','解梦推演','间接付款'])assert.deepEqual(relationshipRule(label+'对象'),{name:label,reverse:false})
})
test('693 unambiguous named action overrides ambiguous object label only for a direct fact',()=>{
 for(const text of ['乙检查了甲。','乙检查甲。','甲被乙检查。']){
  const out=normalize([p('甲',row('乙','检查对象',text)),p('乙')])
  assert.deepEqual(names(out,'乙'),['甲/检查'])
  assert.deepEqual(names(out,'甲'),[])
 }
 for(const text of ['乙没有检查甲。','“乙检查了甲。”','如果乙检查了甲。','乙检查了甲吗？']){
  const out=normalize([p('甲',row('乙','检查对象',text)),p('乙')])
  assert.deepEqual(names(out,'甲'),['乙/检查对象'])
 }
 for(const text of ['乙检查了甲，甲也检查了乙。','乙检查了甲的朋友。','乙检查了甲方。','甲检查乙。']){
  const out=normalize([p('甲',row('乙','检查对象',text)),p('乙')])
  assert.deepEqual(names(out,'甲'),['乙/检查'])
 }
})
test('693 full target retains direction and stable order when another person supplies a new action',()=>{
 const full=p('乙',...Array.from({length:50},(_,i)=>row('人'+i,'老师')))
 const people=[p('甲',row('乙','受助')),p('丙',row('甲','受骗者')),full]
 const first=normalize(people,undefined,undefined,'retain')
 assert.deepEqual(normalize(people.map(p=>({...p,rows:first.get(p.id)!})),undefined,undefined,'retain'),first)
})
test('693 a specific verb subsumes a generic label on that pair only',()=>{
 const out=normalize([p('甲',row('乙','欺骗'),row('丙','欺骗'),row('乙','酬谢'),row('乙','感谢'),row('乙','救助'),row('乙','帮助')),p('乙',row('甲','被诈骗')),p('丙')])
 assert.deepEqual(names(out,'甲'),['乙/诈骗','丙/欺骗','乙/酬谢','乙/救助'])
 assert.match(out.get('甲')![0].item.description,/欺骗.*诈骗/s)
})
test('693 avoid making the person examined act on the examiner',()=>{
 const out=normalize([p('甲',row('乙','检查对象','医师乙检查了甲与丙的尸体，结果没有发现伤口。'),row('丁','尸检对象','丁在现场检验了甲的死因。')),p('乙'),p('丁')])
 assert.deepEqual(names(out,'甲'),[])
 assert.deepEqual(names(out,'乙'),['甲/检查'])
 assert.deepEqual(names(out,'丁'),['甲/尸检'])
})
test('693 ambiguous attribution or conflicting target cannot assign an action to someone else',()=>{
 for(const [label,description] of [
  ['检查对象','据说乙检查了甲的尸体。'],['检查对象','如果乙检查了甲的尸体，线索就不会消失。'],
  ['检查对象','乙检查了甲的尸体，是真的吗？'],['尸检对象','乙没有出席，丙检验了甲的死因。'],['尸检对象','乙回忆丙检验了甲的死因。'],
 ]){
  const out=normalize([p('甲',row('乙',label,description)),p('乙'),p('丙')])
  assert.deepEqual(names(out,"甲"),["乙/"+label])
  assert.deepEqual(names(out,'乙'),[])
 }
 const mismatch=row('乙','受雇','乙雇佣了甲。','丙')
 const out=normalize([p('甲',mismatch),p('乙'),p('丙')])
 assert.deepEqual(out.get('甲'),[mismatch])
 assert.deepEqual(names(out,'丙'),[])
})
test('693 explicit new actions take priority over a provisional inferred group on both cards during import',()=>{
 const proof=groupDescription('甲','同僚')
 const a=p('甲',row('乙','同僚'),row('丙','同僚')),b=p('乙',...Array.from({length:48},(_,i)=>row('人'+i,'老师')),row('甲','同僚'),row('丙','同僚',proof))
 const people=[a,b,p('丙',row('乙','同僚',proof)),p('丁',row('乙','受雇'))]
 const first=normalize(people,undefined,undefined,'retain')
 assert.equal(first.get('乙')!.length,50)
 assert.ok(names(first,'乙').includes('丁/雇佣'))
 assert.deepEqual(names(first,'丙'),[])
 assert.deepEqual(names(first,'丁'),[])
 assert.deepEqual(normalize(people.map(p=>({...p,rows:first.get(p.id)!})),undefined,undefined,'retain'),first)
})
