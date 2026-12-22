import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {emptyWizardState} from '../../desktop/core/novel-import-wizard-state'
import {reconcileWizardReferences} from '../../desktop/core/novel-import-wizard-references'
import {assertWizardRelationships} from '../../desktop/core/novel-import-relationship-roster'
import {importNativeMappings} from '../../desktop/core/novel-import-semantic-state'
import {IMPORT_THEME_PROFILE_ID,IMPORT_THEME_PROFILE_NAME} from "../../desktop/core/novel-import-semantics"
import type {ImportArtifact,ImportSession} from '../../desktop/shared/novel-import'

function session(content:string,...artifacts:ImportArtifact[]){
 const s=JSON.parse(readFileSync('tests/fixtures/novel-import-wizard/legacy-hash.json','utf8')).session as ImportSession
 s.wizardVersion=1
 s.wizard=emptyWizardState()
 s.wizard.step='verify'
 s.wizard.stepState['import-char']='done'
 s.artifacts=artifacts
 s.conflicts=[]
 s.chapters=[{content,id:'ch',start:0,end:content.length,title:'第一章'}]
 return s
}
const entry=(kind:ImportArtifact['kind'],id:string,text:string,facts:Record<string,string>={}):ImportArtifact=>({
 id,name:id,kind,facts,origin:'inferred',schema:2,text,evidence:[{unitId:'u',quote:'合成引文'}],sourceUnitIds:['u'],
})
const card=(name:string,rows:unknown[]=[])=>entry('character',name,'合成角色',{roleType:'SUPPORTING',relationships:JSON.stringify(rows)})
const link=(target:string,relation:string,description:string)=>({target,relation,description,characterId:target})
const family='“爸爸，再讲讲那个故事吧！”小羽追问。爸爸笑着对孩子讲起了旅行家叶舟的传说。'
const child=()=>card('小羽',[link('爸爸','女儿','听爸爸讲故事，父女相处亲近。'),link('叶舟','听众','通过爸爸讲述的传说认识叶舟，追问故事。')])
test('696 Q1 correct only the named family, across cards, settings and panels, without treating a story as acquaintance',()=>{
 const s=session(family+'韩平的儿子韩风已经长大。韩风父子在院子里散步。',
  child(),card('爸爸',[link('小羽','父亲','给他讲故事的父亲。')]),card('叶舟'),
  card('韩风',[link('韩平','儿子','父子同行')]),card('韩平'),
  entry('style','文风','小羽父子对话。“韩风父子在院子里散步。”韩风父子同行。'),
  entry('outline','大纲','小羽父女问答。韩风父子同行。',{chapterIndex:'0'}),
  entry('world','世界','小羽父子',{entityType:'WORLD'}),
  entry('world','设定','设定',{entityType:'SETTING',worldId:'世界',settingType:'MAP',content:JSON.stringify({text:'小羽父女问答'})}))
 const before=structuredClone(s)
 reconcileWizardReferences(s)
 const [a,b,,d,,style,outline,world,setting]=s.artifacts
 assert.deepEqual(JSON.parse(a.facts.relationships),[link('爸爸','孩子','听爸爸讲故事，亲子相处亲近。')])
 assert.equal(JSON.parse(b.facts.relationships)[0].description,'给孩子讲故事的父亲。')
 assert.equal(JSON.parse(d.facts.relationships)[0].relation,'儿子')
 assert.equal(style.text,'小羽亲子对话。“韩风父子在院子里散步。”韩风父子同行。')
 assert.equal(outline.text,'小羽亲子问答。韩风父子同行。')
 assert.equal(world.text,'小羽亲子')
 assert.equal(JSON.parse(setting.facts.content).text,'小羽亲子问答')
 assert.equal(s.chapters[0].content,before.chapters[0].content)
 assertWizardRelationships(s,importNativeMappings(s))
 const once=structuredClone(s)
 reconcileWizardReferences(s)
 assert.deepEqual(s,once)
})
test('696 Q1 preserve a direct meeting, ambiguous alias, a different speaker and later explicit kinship',()=>{
 const style=entry('style','文风','小羽父女对话。')
 const a=child(),b=card('小安')
 a.facts.aliases=b.facts.aliases='["小满"]'
 for(const text of [family+'叶舟与小羽见面了。小羽是他的女儿。',family.replace('小羽','小满'),family.replace('小羽','小安')]){
  const s=session(text,a,b,card('爸爸'),card('叶舟'),style)
  reconcileWizardReferences(s)
  assert.equal(s.artifacts.at(-1)!.text,style.text)
  assert.equal(JSON.parse(s.artifacts[0].facts.relationships).length,2)
 }
})
const rumor='“莫非，是站长把箱里的回声仪给启动了？”乘客猜测道。'
test('696 Q2 qualify conjectural objects in inferred assertions, preserve quoted speech and unaffected facts',()=>{
 const line='回声仪启动导致列车停车。'
 const s=session(rumor+'列车在桥边停车。',{...entry('theme',IMPORT_THEME_PROFILE_ID,line+rumor+'列车在桥边停车。',{sellingPoints:'回声仪启动引发故障'}),name:IMPORT_THEME_PROFILE_NAME},
  entry('narrative','剧情',line,{chapterIndex:'0',order:'0',refs:'[]',reliability:'客观事实'}),
  entry('outline','大纲','乘客猜测回声仪被启动。',{chapterIndex:'0'}))
 reconcileWizardReferences(s)
 const [theme,narrative,outline]=s.artifacts
 assert.match(theme.text,/推测|猜测.+回声仪/u)
 assert.ok(theme.text.endsWith(rumor+'列车在桥边停车。'))
 assert.match(theme.facts.sellingPoints,/推测|猜测/u)
 assert.match(narrative.text,/推测|猜测/u)
 assert.equal(narrative.facts.reliability,'人物推测')
 assert.equal(outline.text,'乘客猜测回声仪被启动。')
 const once=structuredClone(s)
 reconcileWizardReferences(s)
 assert.deepEqual(s,once)
})
test('696 Q2 preserve denials, later confirmations, source documents, locks, adjudicated and frozen fields',()=>{
 const line='回声仪启动。'
 for(const content of [rumor+'后来调查员证实回声仪启动了。','检测表明并非回声仪导致停车。']){
  const s=session(content,entry('style','文风',line))
  reconcileWizardReferences(s)
  assert.equal(s.artifacts[0].text,line)
 }
 const s=session(rumor,entry('style','锁',line),entry('style','裁决',line),{...entry('style','来源',line),origin:'source'})
 s.semanticState={locks:[{artifactId:'锁',field:'text',value:line}]} as ImportSession['semanticState']
 s.conflicts=[{status:'resolved',field:'text',source:{artifactId:'来源'},candidate:{artifactId:'裁决'}}] as ImportSession['conflicts']
 const before=structuredClone(s.artifacts)
 reconcileWizardReferences(s)
 assert.deepEqual(s.artifacts,before)
 const frozen=session(rumor,entry('style','文风',line))
 frozen.publication={} as ImportSession['publication']
 reconcileWizardReferences(frozen)
 assert.equal(frozen.artifacts[0].text,line)
})
test('696 Q1 anonymous dialogue uses the sole family only, quoted pronouns and other children remain unchanged',()=>{
 const a=child()
 a.facts.gender='女'
 const s=session(family,a,card('爸爸',[link('小羽','父亲','给他讲故事，说“给他讲故事”。')]),card('叶舟'),
  entry('style','文风','开头的父子对话。老林给女儿讲故事。'))
 reconcileWizardReferences(s)
 assert.equal(s.artifacts[0].facts.gender??'','')
 assert.equal(JSON.parse(s.artifacts[1].facts.relationships)[0].description,'给孩子讲故事，说“给他讲故事”。')
 assert.equal(s.artifacts[3].text,'开头的亲子对话。老林给女儿讲故事。')
})
test('696 Q1 gender explicitly stated after the child speaks wins, and meeting in person is preserved',()=>{
 const a=child()
 a.facts.gender='女'
 const s=session(family+'小羽，一个安静的女孩，走了出去。叶舟今天终于见到了小羽。',a,card('爸爸'),card('叶舟'))
 reconcileWizardReferences(s)
 assert.equal(s.artifacts[0].facts.gender,'女')
 assert.equal(JSON.parse(s.artifacts[0].facts.relationships)[0].relation,'女儿')
 assert.equal(JSON.parse(s.artifacts[0].facts.relationships).length,2)
})
test('696 Q2 legend and conditional assertion do not confer certainty on a whole mixed account',()=>{
 const s=session('相传是石屋的暗门引起了震动。桥洞没有坍塌。',entry('worldline','事件','桥洞没有坍塌，暗门引起了震动。',{lineId:'l',lineName:'主线',timeKind:'unknown',people:'[]',reliability:'客观事实'}))
 reconcileWizardReferences(s)
 assert.match(s.artifacts[0].text,/桥洞没有坍塌，.*传闻/u)
 assert.equal(s.artifacts[0].facts.reliability,'客观事实')
})
test('696 Q1 a bystander, an in-person account and unrelated family statements remain intact',()=>{
 for(const [body,expected] of [
  ['“爸爸，再讲讲那个故事吧！”小羽听见隔壁的声音。','女儿'],
  [family+'第二天，叶舟当面给小羽讲述了亲身经历。','孩子'],
 ]){
  const text='小羽给自己的女儿讲故事。老王父子前来作客。'
  const s=session(body,child(),card('爸爸'),card('叶舟'),entry('style','文风',text))
  reconcileWizardReferences(s)
  const rows=JSON.parse(s.artifacts[0].facts.relationships)
  assert.equal(rows[0].relation,expected)
  assert.equal(rows.length,2)
  assert.equal(s.artifacts[3].text,text)
 }
})
test('696 Q2 a unique noun alone does not imply the same claim, other uncertain clauses do not mask the claim',()=>{
 const s=session('乘客怀疑暗门导致了震动。',entry('style','文风','暗门锁在仓库。暗门的造型为红色。暗门引起震动，列车可能晚点。'))
 reconcileWizardReferences(s)
 assert.match(s.artifacts[0].text,/^暗门锁在仓库。暗门的造型为红色。.*推测.*，列车可能晚点。$/u)
})
test('696 Q2 independent of character import; Q1 other children are not evidence but pronouns and only daughters are',()=>{
 const s=session(rumor,entry('style','文风','回声仪启动。'))
 s.wizard!.stepState['import-char']='skipped'
 reconcileWizardReferences(s)
 assert.match(s.artifacts[0].text,/推测/u)
 for(const [body,role] of [['小羽和男孩握手。','孩子'],['小羽点点头。她是家中独生女。','女儿']]){
  const f=session(family+body,child(),card('爸爸'),card('叶舟'))
  reconcileWizardReferences(f)
  assert.equal(JSON.parse(f.artifacts[0].facts.relationships)[0].relation,role)
 }
})
test('696 Q1/Q2 speech with gesture, blockquotes and linked uncertain events',()=>{
 const line='回声仪启动。'
 const s=session(family.replace('小羽追问','小羽歪着脑袋问道')+rumor,child(),card('爸爸'),card('叶舟'),
  entry('style','文风','> 小羽父子对话。回声仪启动。\n小羽父子对话。'),
  entry('worldline','ev',line,{lineId:'l',lineName:'主线',timeKind:'unknown',people:'[]',reliability:'客观事实'}),
  entry('narrative','n',line,{chapterIndex:'0',order:'0',refs:'[{"eventId":"ev","reliability":"客观事实"}]',reliability:'客观事实'}))
 reconcileWizardReferences(s)
 assert.equal(s.artifacts[3].text,'> 小羽父子对话。回声仪启动。\n小羽亲子对话。')
 assert.equal(JSON.parse(s.artifacts[5].facts.refs)[0].reliability,'人物推测')
})

test('696 Q1: multiple gestures before speech and a closing dialogue retain the grounded family only',()=>{
 const c=child()
 c.facts.relationships=JSON.stringify([link('爸爸','女儿','听爸爸讲叶舟传说，父女相处亲近。'),link('叶舟','听众','通过传说认识叶舟。')])
 const s=session(family.replace('小羽追问','小羽抬起头，眨了眨眼睛问道'),c,card('爸爸'),card('叶舟'),
  entry('style','文风','结尾借**父女**问答回扣开篇。老王父子绕道回家。'),
  entry('outline','大纲','故事转入父子对话。',{chapterIndex:'0'}))
 reconcileWizardReferences(s)
 assert.deepEqual(JSON.parse(s.artifacts[0].facts.relationships),[link('爸爸','孩子','听爸爸讲叶舟传说，亲子相处亲近。')])
 assert.equal(s.artifacts[3].text,'结尾借**亲子**问答回扣开篇。老王父子绕道回家。')
 assert.equal(s.artifacts[4].text,'故事转入亲子对话。')
})

test('696 Q1: attributions and temporal scopes distinguish narration from verbatim statements',()=>{
 const s=session(family,child(),card('叶舟'),card('爸爸'),
  entry('style','文风','尾声还有父子对话。',{attribution:'结尾父女回忆。',temporalScope:'多年后父子对话的时间'}))
 reconcileWizardReferences(s)
 const a=s.artifacts.at(-1)!
 assert.equal(a.text,'尾声还有亲子对话。')
 assert.equal(a.facts.attribution,'结尾亲子回忆。')
 assert.equal(a.facts.temporalScope,'多年后亲子对话的时间')
})

test('696 Q1: a second speaker or a third person owning the relationship blocks neutralisation',()=>{
 const a=session(family,child(),card('爸爸'),card('叶舟'),entry('style','文风','结尾描写叶舟的父女关系。'))
 reconcileWizardReferences(a)
 assert.equal(a.artifacts.at(-1)?.text,'结尾描写叶舟的父女关系。')
 const b=session(family.replace('小羽追问','小羽抬起头看见小安问道'),child(),card('小安'),card('爸爸'),card('叶舟'))
 reconcileWizardReferences(b)
 assert.equal(JSON.parse(b.artifacts[0].facts.relationships)[0].relation,'女儿')
})

test('696 Q1: a named listener has no direct relationship to a subject of a story even if the storyteller has no profile',()=>{
 const text='旅行者叶舟住在西岛。“妈妈，再讲一个故事！”小羽问。母亲讲起叶舟的传说。'
 for(const met of [false,true]){
  const s=session(text+(met?'小羽当面听叶舟讲过这个故事。':''),
   card('小羽',[link('叶舟','听众','小羽听母亲讲述叶舟的传说。')]),card('叶舟'))
  reconcileWizardReferences(s)
  assert.equal(JSON.parse(s.artifacts[0].facts.relationships).length,met?1:0)
 }
})

test('696 Q1: require a local, attributed account of this person before dropping a listener',()=>{
 const ask='“妈妈，再讲一个故事！”小羽问。'
 const tell='母亲讲起叶舟的传说。'
 for(const [body,drop] of [
  [ask+tell,true],
  ['“妈妈，叶舟后来去了哪里？”小羽抬起头，眨了眨眼睛追问。',true],
  ['小羽追问：“妈妈，叶舟的故事后来呢？”',true],
  ['“妈妈，再讲一个故事！”小羽听见小安追问。'+tell,false],
  ['“妈妈，叶舟后来去了哪里？”小羽抬起头看见小安问道。',false],
  [ask+'“很久以前，有位旅客。”\n“妈妈，叶舟后来怎么了？”',true],
  [ask+'“很久以前，有位旅客。”\n“妈妈，叶舟后来怎么了？”小安问。',false],
  [ask+'“很久以前，有位旅客。”\n“爸爸，叶舟后来怎么了？”',false],
  [ask+'“那是一位旅客。”\n“妈妈，叶舟不是还在车上吗？”',true],
  [ask+'“这传说没有人能证实。”\n“妈妈，叶舟的故事还有后续吗？”',true],
  [ask+'母亲讲起小安的故事。旅行者叶舟住在西岛。',false],
  [ask+'母亲没有讲叶舟的故事。',false],
  [ask+'母亲给小安讲述叶舟的传说。',false],
  [ask+'大家各自回家了。第二天，母亲讲起了叶舟的传说。',false],
  [ask+'母亲讲起了卖火柴的孩子。叶舟在台上讲述故事，小羽认真听着。',false],
 ] as const){
  const row=link('叶舟','听众','小羽听母亲讲述叶舟的传说。')
  const s=session(body,card('小羽',[row]),card('叶舟'),card('小安'))
  reconcileWizardReferences(s)
  assert.deepEqual(JSON.parse(s.artifacts[0].facts.relationships),drop?[]:[row],body)
  const once=structuredClone(s);reconcileWizardReferences(s);assert.deepEqual(s,once)
 }
})

test('696 Q1: listening to the subject directly wins over hearing an account on another occasion',()=>{
 for(const extra of ['叶舟在台上讲述故事，小羽认真听着。','叶舟给小羽讲述了这个故事。','小羽听叶舟讲述了故事。','叶舟亲自讲述了下一章。小羽鼓掌。']){
  const s=session(family+extra,child(),card('爸爸'),card('叶舟'))
  reconcileWizardReferences(s)
  assert.ok(JSON.parse(s.artifacts[0].facts.relationships).some((r:{target:string})=>r.target==='叶舟'),extra)
 }
 const s=session('“妈妈，再讲一个故事！”小羽问。',card('小羽',[link('叶舟','听众','小羽听妈妈讲述叶舟的传说。')]),card('叶舟'))
 s.chapters.push({...s.chapters[0],id:'ch2',content:'妈妈讲起叶舟的传说。'})
 reconcileWizardReferences(s)
 assert.equal(JSON.parse(s.artifacts[0].facts.relationships).length,1)
})

test('696 Q1: neutral language for a dialogue framing a story does not require a separate card for the adult',()=>{
 const s=session('“妈妈，旅程结束了吗？”小羽追问。母亲讲述了一段故事。',
  card('小羽'),entry('style','写法','- **母女对话框架**。老陈母子问答。'),
  entry('outline','章节','尾声切换到母子对话。',{chapterIndex:'0'}))
 reconcileWizardReferences(s)
 assert.equal(s.artifacts[1].text,'- **亲子对话框架**。老陈母子问答。')
 assert.equal(s.artifacts[2].text,'尾声切换到亲子对话。')
})
test('696 Q2: distinguish a conjectured device activation across modifiers from an unrelated property',()=>{
 const s=session(rumor,entry('style','写法','启动仓库里的回声仪。回声仪的颜色为金色。站长用回声仪启动了列车。乘客以工具箱中的回声仪寻找同伴。'))
 reconcileWizardReferences(s)
 assert.equal(s.artifacts[0].text,'启动仓库里的回声仪（仅为推测）。回声仪的颜色为金色。站长用回声仪（仅为推测）启动了列车。乘客以工具箱中的回声仪（仅为推测）寻找同伴。')
})

test('696 review: denials, explicit gender and rhetorical use are not evidence of an ungrounded story',()=>{
 const row=link('叶舟','听众','小羽听母亲讲述叶舟的传说。')
 const s=session('小羽是个姑娘。“妈妈，再讲个故事吧！”小羽问。“我从来没讲过这件事。”“妈妈，叶舟什么时候来？”'+rumor,
  card('小羽',[row]),card('叶舟'),entry('style','写法','母女问答。作者用回声仪作比喻，以回声仪为例解释命名。'))
 reconcileWizardReferences(s)
 assert.deepEqual(JSON.parse(s.artifacts[0].facts.relationships),[row])
 assert.equal(s.artifacts[2].text,'母女问答。作者用回声仪作比喻，以回声仪为例解释命名。')
})

test('697 R1: omitted child in a parent profile, narrative headline and frame in the outline',()=>{
 const dad=card('爸爸')
 dad.facts.personality='他与女儿的讲故事互动展现耐心。邻居与女儿的交谈。邻居回家，与女儿交谈。“与女儿的讲故事互动”。'
 const c=child()
 c.facts.aliases='["小燕"]'
 const s=session(family,dad,c,card('叶舟'),
  entry('narrative','父子对话：重述旅途','以父子对话收束。',{chapterIndex:'0',order:'0',refs:'[]',reliability:'客观事实'}),
  entry('outline','章节','重述旅途。',{chapterIndex:'0',temporalScope:'另一条为父子的现代讲述框架'}),
  {...entry('theme',IMPORT_THEME_PROFILE_ID,'亲情',{synopsis:'小燕父子问答。'}),name:IMPORT_THEME_PROFILE_NAME},
  entry('item','父子对话','作品集'))
 const original=structuredClone(s)
 reconcileWizardReferences(s)
 assert.equal(s.artifacts[0].facts.personality,'他与孩子的讲故事互动展现耐心。邻居与女儿的交谈。邻居回家，与女儿交谈。“与女儿的讲故事互动”。')
 assert.equal(s.artifacts[3].name,'亲子对话：重述旅途')
 assert.equal(s.artifacts[3].id,'父子对话：重述旅途')
 assert.equal(s.artifacts[4].facts.temporalScope,'另一条为亲子的现代讲述框架')
 assert.equal(s.artifacts[5].facts.synopsis,'小燕亲子问答。')
 assert.equal(s.artifacts[6].name,'父子对话')
 assert.deepEqual(s.artifacts.map(a=>a.evidence),original.artifacts.map(a=>a.evidence))
 assert.deepEqual(s.chapters,original.chapters)
 const once=structuredClone(s);reconcileWizardReferences(s);assert.deepEqual(s,once)
})

test('697 R1: a different family and an adjudication prevent broad changes to inferred claims',()=>{
 const dad=card('爸爸')
 dad.facts.personality='与儿子的相处十分自然。'
 const mother=card('母亲')
 mother.facts.personality='与儿子的相处十分自然。'
 const s=session(family+'“妈妈，再讲一个故事！”小浩问。小浩是一个男孩。',dad,child(),card('叶舟'),mother,
  card('小浩',[link('母亲','儿子','母子同行')]),entry('narrative','父子对话','父子问答',{chapterIndex:'0',order:'0',refs:'[]',reliability:'客观事实'}))
 reconcileWizardReferences(s)
 assert.equal(s.artifacts[0].facts.personality,'与孩子的相处十分自然。')
 assert.equal(s.artifacts[3].facts.personality,mother.facts.personality)
 assert.equal(s.artifacts[5].name,'父子对话')
 const frozen=session(family,dad,child(),card('叶舟'),s.artifacts[5])
 frozen.conflicts=[{status:'resolved',field:'name',source:{artifactId:'父子对话'},candidate:{artifactId:'爸爸'}}] as ImportSession['conflicts']
 reconcileWizardReferences(frozen)
 assert.equal(frozen.artifacts[0].facts.personality,dad.facts.personality)
 assert.equal(frozen.artifacts[3].name,'父子对话')
})

test('697 R1: only indirect hearing, including descriptions explicitly denying direct contact',()=>{
 for(const [label,description] of [
  ['传说听众','小羽只从爸爸的讲述中听到叶舟的故事，二人无直接互动。'],
  ['间接关系','仅从爸爸的故事中得知叶舟，双方没有直接交往。'],
  ['故事听众','听爸爸讲述了叶舟的事迹。'],
 ]){
  for(const [meeting,direct] of [['',false],['小羽后来见到了叶舟。',true],['小羽此前从未见到叶舟。',false],['小羽和叶舟从未见面。',false],['「小羽，你见过叶舟吗？」旁人问。',false],['小羽和叶舟从未见面，今天却当面告别。',true]] as const){
   const a=card('小羽',[link('爸爸','孩子','听爸爸讲故事。'),link('叶舟',label,description)])
   const s=session(family+meeting,a,card('爸爸'),card('叶舟'))
   reconcileWizardReferences(s)
   assert.deepEqual(JSON.parse(s.artifacts[0].facts.relationships).map((r:{target:string})=>r.target),direct?['爸爸','叶舟']:['爸爸'],label+meeting)
  }
 }
})

test('697 R1: a second known child, a protected parent or a quoted title vetoes an anonymous edit',()=>{
 const dad=card('爸爸',[link('小羽','父亲','一起聊天。'),link('小晗','父亲','亲自接送。')])
 dad.facts.personality='与儿子的相处十分自然。'
 const s=session(family+'小晗是家中的独子。',dad,child(),card('叶舟'),card('小晗'),
  entry('narrative','“父子对话”','讲述。',{chapterIndex:'0',order:'0',refs:'[]',reliability:'客观事实'}))
 reconcileWizardReferences(s)
 assert.equal(s.artifacts[0].facts.personality,dad.facts.personality)
 assert.equal(s.artifacts.at(-1)?.name,'“父子对话”')
 const locked=session(family,child(),card('叶舟'),{...card('爸爸'),facts:{...card('爸爸').facts,personality:dad.facts.personality}})
 locked.semanticState={locks:[{artifactId:'爸爸',field:'personality',value:dad.facts.personality}]} as ImportSession['semanticState']
 reconcileWizardReferences(locked)
 assert.equal(locked.artifacts.at(-1)?.facts.personality,dad.facts.personality)
})

test('697 R4: qualify a transformation attributed by pronoun only to the conjectured object',()=>{
 const appearance='青玉镜本身外形不详；其化出的光环中，有一只白鸟。旁边的灯是红色。'
 const text='“莫非，是信使将图纸上记载的，那块精心打磨的青玉镜给催动了？”'
 for(const [extra,expected] of [['','青玉镜本身外形不详；推测由其化出的光环中，有一只白鸟。旁边的灯是红色。'],['信使证实青玉镜被催动。',appearance]]){
  const s=session(text+extra,entry('item','青玉镜','推测中的器物。',{appearance}),entry('item','石镜','陈列物',{appearance:'其化出的光环中，有一只白鸟。'}))
  reconcileWizardReferences(s)
  assert.equal(s.artifacts[0].facts.appearance,expected)
  assert.equal(s.artifacts[1].facts.appearance,'其化出的光环中，有一只白鸟。')
  const once=structuredClone(s);reconcileWizardReferences(s);assert.deepEqual(s,once)
 }
 for(const line of ['灯放在桌上；其化出的光环中，有一只白鸟。','“其化出的光环发亮。”','其外壳由黄金制成。','其化出的光环并未出现。','其化出的光环可能存在。']){
  const s=session(text,entry('item','青玉镜','推测中的器物。',{appearance:line}))
  reconcileWizardReferences(s)
  assert.equal(s.artifacts[0].facts.appearance,line)
 }
})

const oralHistory='“阿檀，故事好听吗？”一位妇人问。\n“妈妈，这故事是亲身经历吗？”阿檀托着腮，眨巴着眼睛问道。\n“是外婆从小讲给我听的。”\n“妈妈，南川后来去了哪儿？”\n“没有人知道。”'
function selectedFamily(body=oralHistory){
 const mother=card('妈妈')
 mother.text='阿檀的母亲，常给孩子讲述异乡见闻，并告诉女儿传说未必有据。'
 const listener=card('阿檀')
 listener.text='一个小孩，坐听灰发母亲讲述南川远游的传说，并追问结局。'
 const traveler=card('南川',[
  link('阿檀','传说人物','听故事的小孩，听到南川远游的传说并追问结局。'),
  link('妈妈','故事讲述者','给孩子讲述南川传说的母亲，只是转述并非亲历。'),
 ])
 const s=session(body,mother,listener,traveler)
 s.wizard!.candidates.character=s.artifacts.map(a=>({id:a.id,name:a.name,kind:'character',aliases:[],selected:true,chapterCount:1,sources:['body'],sourceArtifactIds:[]}))
 return s
}
const linksOf=(s:ImportSession,index:number)=>(JSON.parse(s.artifacts[index].facts.relationships||'[]') as ReturnType<typeof link>[]).map(r=>[r.target,r.characterId,r.relation])
test('697 R1: pronouns tied to the named listener in an inferred motive or stage stay neutral',()=>{
 const s=selectedFamily(),f=s.artifacts[0].facts
 const story='给阿檀讲述南川远游的传说，回答他关于归期的追问。'
 const goal='向女儿阿檀讲古老故事，让故事能安抚她对风浪的担忧'
 f.motivations=JSON.stringify([{items:[{text:goal,importance:4}]}])
 f.arcStages=JSON.stringify([{id:'s',name:story,description:story,tags:[],markers:[],changes:[],isDebut:true}])
 reconcileWizardReferences(s)
 const result=s.artifacts[0].facts,stage=JSON.parse(result.arcStages)[0]
 assert.equal(JSON.parse(result.motivations)[0].items[0].text,'向孩子阿檀讲古老故事，让故事能安抚孩子对风浪的担忧')
 assert.equal(stage.description,story.replace('他关于','孩子关于'))
 assert.equal(stage.name,story)
 const once=structuredClone(s);reconcileWizardReferences(s);assert.deepEqual(s,once)
})

test('697 R1: retain quotations, explicit gender, ambiguous subjects and unrelated pronouns',()=>{
 const clue='给阿檀讲故事，回答他关于归期的追问。'
 for(const [text,body] of [
  ['“'+clue+'”',oralHistory],[clue,oralHistory+'阿檀是一个男孩。'],
  ['给阿檀讲林姨的故事，回答她关于归期的追问。',oralHistory],
  ['给阿檀讲故事。回答她关于归期的追问。',oralHistory],
  ['给阿檀讲故事，回答她们关于归期的追问。',oralHistory],
  ['朋友给阿檀讲故事，回答他关于归期的追问。',oralHistory],
  ['给阿檀讲故事，南川回答他关于归期的追问。',oralHistory],
  ['给阿檀讲故事，让故事中的南川安抚她对归期的担忧。',oralHistory],
  ['给阿檀讲故事，回应她关于归期的来信，拒绝林姨的追问。',oralHistory],
  ['给阿檀讲南川询问归期的传说，回答他关于归期的追问。',oralHistory],
 ]){
  const s=selectedFamily(body)
  s.artifacts[0].facts.motivations=JSON.stringify([{items:[{text,importance:5}]}])
  reconcileWizardReferences(s)
  assert.equal(JSON.parse(s.artifacts[0].facts.motivations)[0].items[0].text,text)
 }
})

test('697 R1: permit an abbreviated tale only for the same named subject, action and listener question',()=>{
 for(const [topic,expected] of [['南川远游','孩子'],['南川回家','她'],['南川','她'],['林姨远游','她']]){
  const s=selectedFamily(),description='坐在长椅上给阿檀讲'+topic+'的故事，回应她关于渡船、归期的追问。'
  s.artifacts[1].text='小孩，听妈妈讲述南川乘船远游的故事。'
  s.artifacts[0].facts.arcStages=JSON.stringify([{id:'a',name:'归期',description,tags:[],markers:[],changes:[],isDebut:true}])
  reconcileWizardReferences(s)
  assert.equal(JSON.parse(s.artifacts[0].facts.arcStages)[0].description,description.replace('她',expected))
 }
})

test('697 R1: reciprocal parent and child grounded by selected profiles and continued dialogue, without reverse legend edges',()=>{
 const s=selectedFamily()
 delete s.artifacts[0].facts.relationships
 const before=structuredClone(s)
 reconcileWizardReferences(s)
 assert.deepEqual(linksOf(s,0),[['阿檀','阿檀','母亲']])
 assert.deepEqual(linksOf(s,1),[['妈妈','妈妈','孩子']])
 assert.deepEqual(linksOf(s,2),[])
 assert.equal(s.artifacts[0].text,before.artifacts[0].text.replace('女儿','孩子'))
 assert.deepEqual(s.chapters,before.chapters)
 assert.deepEqual(s.wizard!.candidates,before.wizard!.candidates)
 assertWizardRelationships(s,importNativeMappings(s))
 const once=structuredClone(s);reconcileWizardReferences(s);assert.deepEqual(s,once)
})
test('697 R1: abstain on missing corroboration, a new speaker, ambiguity, or protected choices',()=>{
 for(const alter of [
  (s:ImportSession)=>{s.chapters[0].content=oralHistory.split('“妈妈，南川')[0]},
  (s:ImportSession)=>{s.chapters[0].content=oralHistory.replace('哪儿？”','哪儿？”小琴追问。')},
  (s:ImportSession)=>{s.chapters[0].content=oralHistory.replace('妈妈，南川','爸爸，南川')},
  (s:ImportSession)=>{s.chapters[0].content=oralHistory.replace('是外婆从小讲给我听的。','我不是你的母亲。')},
  (s:ImportSession)=>{s.chapters[0].content=oralHistory.replace('是外婆从小讲给我听的。','我只是在扮演你的母亲。')},
  (s:ImportSession)=>{s.chapters[0].content='今天和老师排练，老师扮演妈妈。'+oralHistory},
  (s:ImportSession)=>{s.chapters[0].content=oralHistory+'\n这位妇人其实不是阿檀的母亲。'},
  (s:ImportSession)=>{s.chapters[0].content=oralHistory+'\n老师和阿檀结束了排练。'},
  (s:ImportSession)=>{s.artifacts[0].name=s.wizard!.candidates.character![0].name='周宁';s.chapters[0].content=oralHistory+'村里传言周宁是阿檀的母亲，但后来证实为假。'},
  (s:ImportSession)=>{s.artifacts[0].text='村里的老人，也讲故事。'},
  (s:ImportSession)=>{s.artifacts[1].text='喜欢散步的小孩。'},
  (s:ImportSession)=>{s.artifacts[0].text='阿檀和小琴的母亲。'},
  (s:ImportSession)=>{s.wizard!.candidates.character![0].selected=false},
  (s:ImportSession)=>{s.wizard!.candidates.character![2].aliases=['阿檀']},
  (s:ImportSession)=>{s.artifacts[0].origin='source'},
  (s:ImportSession)=>{s.semanticState={locks:[{artifactId:'妈妈',field:'relationships',value:'[]'}]} as ImportSession['semanticState']},
  (s:ImportSession)=>{s.conflicts=[{status:'resolved',field:'relationships',source:{artifactId:'阿檀'},candidate:{artifactId:'妈妈'}}] as ImportSession['conflicts']},
 ]){
  const s=selectedFamily()
  alter(s)
  reconcileWizardReferences(s)
  assert.deepEqual(linksOf(s,0),[],String(alter))
  assert.deepEqual(linksOf(s,1),[],String(alter))
  assert.equal(linksOf(s,2).length,2,String(alter))
 }
})
test('697 R1: preserve each witnessed meeting independently and retain grounded gender',()=>{
 for(const [extra,targets] of [
  ['阿檀长大后与南川见面了。',['阿檀']],
  ['母亲后来亲自见到了南川。',['妈妈']],
  ['南川亲自给阿檀讲故事。',['阿檀']],
  ['南川听完故事后拥抱了阿檀。',['阿檀']],
  ['南川听完故事后拥抱了妈妈。',['妈妈']],
  ['南川走进屋里。他拥抱了阿檀。',['阿檀']],
  ['妈妈走到桥边。南川上前与她握手。',['妈妈']],
  ['南川走进屋里。蜡烛熄灭了。他拥抱了阿檀。',[]],
  ['母亲和南川见过面。阿檀当面拜访南川。',['阿檀','妈妈']],
 ] as const){
  const s=selectedFamily(oralHistory+'\n阿檀是一个女孩。'+extra)
  reconcileWizardReferences(s)
  assert.deepEqual(linksOf(s,2).map(r=>r[0]),targets,extra)
  assert.match(s.artifacts[0].text,/告诉女儿/u)
 }
})

test('697 R1: uninterrupted account spanning reflective prose, with a named subject in later turns',()=>{
 const body=oralHistory.replace('“妈妈，南川后来去了哪儿？”',[
  '阿檀出神地想了一会儿。',
  '“妈妈，后来呢？”',
  '“南川从小镇启程。'+'山路曲折延向远方。'.repeat(36)+'”',
  '“又过去一段时间。'+'田野长满了青草。'.repeat(36)+'”',
  '“妈妈，南川最后去哪里了？”',
 ].join('\n'))
 const s=selectedFamily(body)
 s.artifacts[0].text='阿檀的母亲，常在屋里讲述南川的远游，并告诉女儿传说未必有据。'
 reconcileWizardReferences(s)
 assert.deepEqual(linksOf(s,0),[['阿檀','阿檀','母亲']])
 assert.deepEqual(linksOf(s,1),[['妈妈','妈妈','孩子']])
 assert.deepEqual(linksOf(s,2),[])
 assert.match(s.artifacts[0].text,/告诉孩子/u)
})
test('697 R1: other listeners and relatives bar recovery, and a different legendary person keeps both edges',()=>{
 for(const body of [
  oralHistory+'“妈妈，讲讲故事。”小琴追问。',
  oralHistory.replace('“妈妈，南川','小琴走了进来。“妈妈，南川'),
  oralHistory.replace('南川后来去了哪儿','明天吃什么'),
 ]){
  const s=selectedFamily(body)
  reconcileWizardReferences(s)
  assert.deepEqual(linksOf(s,0),[],body)
 }
 const s=selectedFamily(oralHistory.replace('南川','西川'))
 reconcileWizardReferences(s)
 assert.equal(linksOf(s,2).length,2)
 for(const origin of ['inferred','source','confirmed'] as const){
  const sibling=selectedFamily()
  sibling.artifacts.push({...card('小琴',[link('妈妈','孩子','相互交谈。')]),origin})
  reconcileWizardReferences(sibling)
  assert.equal(linksOf(sibling,0).length,0,origin)
 }
})

test('697 R1: preserve excluded story subjects and do not overflow either profile at fifty links',()=>{
 const excluded=selectedFamily()
 excluded.wizard!.candidates.character![2].selected=false
 reconcileWizardReferences(excluded)
 assert.equal(linksOf(excluded,2).length,2)
 const full=selectedFamily()
 full.artifacts[0].facts.relationships=JSON.stringify(Array.from({length:50},(_,i)=>({target:'旧识'+i,relation:'朋友',description:'多年旧友。'})))
 reconcileWizardReferences(full)
 assert.equal(linksOf(full,0).length,50)
 assert.equal(linksOf(full,1).length,0)
})

test('697 R1: reserve capacity across simultaneous parent pairs before adding either direction',()=>{
 for(const size of [49,48]){
  for(const reverse of [false,true]){
   const s=selectedFamily()
   s.chapters.push({...s.chapters[0],id:'ch2',content:oralHistory.replaceAll('妈妈','爸爸')})
   s.artifacts.push({...card('爸爸'),text:'阿檀的父亲，常给孩子讲述异乡见闻。'})
   s.wizard!.candidates.character!.push({...s.wizard!.candidates.character![0],id:'爸爸',name:'爸爸'})
   s.artifacts[1].text+='坐听父亲讲述南川远游的传说。'
   s.artifacts[1].facts.relationships=JSON.stringify(Array.from({length:size},(_,i)=>({target:'其他'+i,relation:'同伴',description:'同行'})))
   if(reverse)s.artifacts.reverse()
   reconcileWizardReferences(s)
   const count=(name:string)=>linksOf(s,s.artifacts.findIndex(a=>a.name===name)).length
   assert.deepEqual([count('妈妈'),count('阿檀'),count('爸爸')],size===49?[0,49,0]:[1,50,1])
   const once=structuredClone(s)
   reconcileWizardReferences(s)
   assert.deepEqual(s,once)
  }
 }
})

test('697 R1: preserve names, quotes, stage titles and references while correcting owned tags and narrator attributions',()=>{
 const s=selectedFamily(oralHistory.replace('妈妈，南川','可是妈妈，南川'))
 const f=s.artifacts[0].facts
 f.personality='她说“还不知道”，在女儿追问时补充了细节；最终究竟传给女儿多少信息，并未说明。邻居在女儿追问时微笑。'
 f.arcStages=JSON.stringify([{id:'first',name:'母女互动',description:'讲故事。',tags:['母女互动','父子互助','“母子问答”'],markers:[],changes:[],isDebut:true}])
 s.artifacts.push(entry('worldline','trip','旅行',{lineId:'l',lineName:'主线',timeKind:'unknown',people:'[]',reliability:'客观事实'}),
  entry('narrative','n','口述',{chapterIndex:'0',order:'0',refs:JSON.stringify([{eventId:'trip',reliability:'客观事实',attribution:'全知叙述者记录母子对话'}]),reliability:'客观事实',attribution:'“母子对话”'}))
 reconcileWizardReferences(s)
 const updated=s.artifacts[0].facts,stage=JSON.parse(updated.arcStages)[0]
 assert.equal(updated.personality,'她说“还不知道”，在孩子追问时补充了细节；最终究竟传给孩子多少信息，并未说明。邻居在女儿追问时微笑。')
 assert.deepEqual(stage.tags,['亲子互动','父子互助','“母子问答”'])
 assert.equal(stage.name,'母女互动')
 const narrative=s.artifacts.at(-1)!.facts
 assert.equal(narrative.attribution,'“母子对话”')
 assert.deepEqual(JSON.parse(narrative.refs),[{eventId:'trip',reliability:'客观事实',attribution:'全知叙述者记录亲子对话'}])
 assert.deepEqual(linksOf(s,2),[])
})

test('697 R1: a named parent needs direct identification, retaining a preexisting edge and an unrelated speaker',()=>{
 const s=selectedFamily('周宁是阿檀的母亲。\n'+oralHistory)
 const p=s.artifacts[0]
 p.name=s.wizard!.candidates.character![0].name='周宁'
 p.facts.relationships=JSON.stringify([link('阿檀','母亲','常陪孩子看海。')])
 const spoken='全知叙述者记录母子对话'
 s.artifacts.push(card(spoken),entry('narrative','n','对话',{chapterIndex:'0',order:'0',refs:'[]',attribution:spoken,reliability:'客观事实'}))
 reconcileWizardReferences(s)
 assert.deepEqual(linksOf(s,1),[['周宁','妈妈','孩子']])
 assert.equal(s.artifacts[0].facts.relationships,p.facts.relationships)
 assert.equal(s.artifacts.at(-1)?.facts.attribution,spoken)
})

test('697 R1: allow a described parent while excluding someone else’s parent, denials and different speakers',()=>{
 for(const [lead,expected] of [
  ['听温柔的妈妈讲',1],['正听着和蔼可亲的母亲讲',1],['听年轻母亲讲',1],['听正值中年的妈妈讲',1],
  ['听南川的母亲讲',0],['听小琴的妈妈讲',0],['听邻居的母亲讲',0],['并未坐听母亲讲',0],['南川坐听母亲讲',0],
 ] as const){
  const s=selectedFamily()
  s.artifacts[1].text='村里的孩子，'+lead+'南川远游的传说。'
  reconcileWizardReferences(s)
  assert.equal(linksOf(s,0).length,expected,lead)
 }
})
