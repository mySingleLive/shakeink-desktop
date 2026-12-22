import assert from 'node:assert/strict'
import {test} from 'node:test'
import {applyFactEdits, canEditFact, hasFactWitness} from '../../desktop/core/novel-import-fact-edit'
import type {ImportArtifact} from '../../desktop/shared/novel-import'

const subject = (facts: Record<string,string> = {}): ImportArtifact => ({
  id:'a', name:'林舟', kind:'character', origin:'inferred', schema:2, text:'林舟是林家长子，曾出海。',
  facts:{roleType:'SUPPORTING', ...facts}, sourceUnitIds:['s'], evidence:[{unitId:'s', quote:'林舟出海。'}],
})
const rank = (field:string) => ({field, before:'长子', after:'次子'})
const cite = (quote='林舟是林家次子。') => [{unitId:'u',quote}]

test('669 同一事实跨字段原子修改，保留制度名、Markdown、引语、关系与来源',()=>{
  const personality = '## 行事\r\n\r\n- 作为**长子**，他回家了。\r\n\r\n| 事 | 由 |\r\n| --- | --- |\r\n| 出海 | 避雨 |'
  const a = subject({personality,occupation:'林家长子',backstory:'长子继承制下，他是家里的长子。',
    growthArc:'早年坚信长子继承制。', relationships:'[{"target":"林溪","description":"姐姐"}]',
    sampleDialogue:'“我要走了。”\n\n“再会。”'})
  const original=structuredClone(a)
  const all=['text','personality','occupation','backstory'].map(rank)
  for (const drop of all) assert.equal(applyFactEdits(a,'text',all.filter(x=>x!==drop),cite(),[a]),undefined)
  const next=applyFactEdits(a,'text',all,cite(),[a])
  assert.deepEqual(next,{...a,text:'林舟是林家次子，曾出海。',facts:{...a.facts,
    occupation:'林家次子',personality:personality.replace('长子','次子'),backstory:'长子继承制下，他是家里的次子。'}})
  assert.notEqual(next,a)
  assert.notEqual(next!.facts,a.facts)
  assert.deepEqual(a,original)
  assert.equal(applyFactEdits(next!,'text',all,cite(),[next!]),undefined)
  assert.equal(applyFactEdits(a,'text',[...all,rank('growthArc')],cite(),[a]),undefined)
})

test('669 拒绝无关改写、缺证、主字段遗漏、重复项目、超出八处或同一处命中多次',()=>{
  const a=subject({appearance:'灰衣'})
  const e=rank('text')
  for (const edits of [[],[e,e],[e,rank('backstory')],[e,{field:'appearance',before:'灰衣',after:'黑衣'}],
    [{...e,before:'长子，曾出海'}],[{...e,before:'长子',after:''}],[{...e,before:'长',after:'次'}]]) {
    assert.equal(applyFactEdits(a,'text',edits,cite('林舟是林家次子，穿着黑衣。'),[a]),undefined)
  }
  assert.equal(applyFactEdits(a,'appearance',[e],cite(),[a]),undefined)
  assert.equal(applyFactEdits(a,'text',[e],[],[a]),undefined)
  assert.equal(applyFactEdits(a,'text',[e],cite('林舟是个水手。'),[a]),undefined)
  assert.equal(applyFactEdits({...a,text:'长子与另一位长子交谈。'},'text',[e],cite(),[a]),undefined)
  const fields=['personality','backstory','occupation','appearance','abilities','desires','habits','growthArc']
  const b=subject(Object.fromEntries(fields.map(f=>[f,'长子回乡。'])))
  assert.equal(applyFactEdits(b,'text',['text',...fields].map(rank),cite(),[b]),undefined)
  delete b.facts.growthArc
  assert.ok(applyFactEdits(b,'text',['text',...fields.slice(0,7)].map(rank),cite(),[b]))
})

test('669 证据必须含完整新词，不能插入标记、否定、空白、标点、超长内容或占位',()=>{
  const a=subject()
  for(const after of ['**次子**','次子\n改','次子 ','次子。','长子','非长子','子','未知','未提及','次'.repeat(33),'次\u200b子','次·']){
    assert.equal(applyFactEdits(a,'text',[{...rank('text'),after}],cite('林舟是'+after+'。'),[a]),undefined,after)
  }
  for (const q of ['他并非次子。','林舟不是次子。','家族采取次子继承制。']) {
    assert.equal(applyFactEdits(a,'text',[rank('text')],cite(q),[a]),undefined,q)
  }
  const age={...a,text:'年仅17岁。'}
  assert.equal(applyFactEdits(age,'text',[{field:'text',before:'17',after:'18'}],cite('其实是118岁。'),[age]),undefined)
  assert.equal(applyFactEdits(age,'text',[{field:'text',before:'7',after:'8'}],cite('年仅8岁。'),[age]),undefined)
})

test('669 拒绝来源、确认值、被保护的字段、结构体和身份变更',()=>{
  const a=subject({roleType:'SUPPORTING',aliases:'["老林"]',relationships:'[]',age:'17',reliability:'人物推测',
    temporalScope:'第一年',attribution:'林舟',name:'林舟',sampleDialogue:'长子回家。',catchphrase:'老林',characterId:'x',
    personalityTags:'["偏执"]',backstory:'{"经历":"长子"}',content:'内容'})
  for (const origin of ['confirmed','source'] as const) {
    const b={...a,origin}
    assert.equal(canEditFact(b,'text'),false)
    assert.equal(applyFactEdits(b,'text',[rank('text')],cite(),[b]),undefined)
  }
  for (const key of ['roleType','relationships','reliability','temporalScope','attribution','name','sampleDialogue','catchphrase',
    'characterId','personalityTags','content','__proto__','missing','constructor','backstory','facts.age']) {
    assert.equal(canEditFact(a,key),false,key)
  }
  for (const kind of ['world','outline','narrative'] as const) assert.equal(canEditFact({...a,kind},'text'),false)
  assert.equal(canEditFact({...a,kind:'item'},'age'),false)
  assert.equal(canEditFact(a,'age'),true)
  assert.equal(canEditFact(a,'aliases'),true)
})

test('669 不改动代码与图、链接、HTML、标题、引述和 JSON，普通段落不受其他段代码影响',()=>{
  for (const personality of ['`长子`','    长子','~~~mermaid\ngraph TD\nA[长子]\n~~~','```\n长子\n```',
    '[长子](https://invalid.example)','[家谱](https://invalid.example/长子)','<a href="长子">家谱</a>',
    '## 长子','> 我是长子。','“我是长子。”','{"role":"长子"}','[{"role":"长子"}]']) {
    const a=subject({personality})
    assert.equal(applyFactEdits(a,'text',[rank('text'),rank('personality')],cite(),[a]),undefined,personality)
  }
  const body='~~~mermaid\ngraph TD\nA[家]-->B[港口]\n~~~\n\n| 身份 |\n| --- |\n| **长子** |'
  const a=subject({personality:body})
  assert.equal(applyFactEdits(a,'text',[rank('text'),rank('personality')],cite(),[a])?.facts.personality,body.replace('长子','次子'))
})

test('669 简介单行且至多 80 个码点，人物描述上限 2000 UTF-16 单元，不能截断',()=>{
  const edit={field:'text',before:'水手',after:'领航员'}
  const evidence=cite('林舟是一位领航员。')
  const a={...subject(),text:'𠮷'.repeat(77)+'水手'}
  assert.ok(applyFactEdits(a,'text',[edit],evidence,[a]))
  for(const text of [a.text+'。','水手\n在此。','**水手**在此。']){
    assert.equal(applyFactEdits({...a,text},'text',[edit],evidence,[a]),undefined)
  }
  const b=subject({personality:'𠮷'.repeat(998)+'水手。'})
  assert.equal(applyFactEdits(b,'personality',[{...edit,field:'personality'}],evidence,[b])?.facts.personality.length,2000)
  b.facts.personality+='人'
  assert.equal(applyFactEdits(b,'personality',[{...edit,field:'personality'}],evidence,[b]),undefined)
})

test('669 物品和场景可修正常规文本，结构对象保持不变',()=>{
  const item:ImportArtifact={...subject(),kind:'item',name:'铁壶',text:'壶身由白银打造。',facts:{appearance:'壶身是白银色。',effects:'[]'}}
  const edits=['text','appearance'].map(field=>({field,before:'白银',after:'黄铜'}))
  const evidence=cite('铁壶由黄铜打造。')
  assert.deepEqual(applyFactEdits(item,'appearance',edits,evidence,[item]),{...item,text:'壶身由黄铜打造。',facts:{appearance:'壶身是黄铜色。',effects:'[]'}})
  const scene:ImportArtifact={...item,kind:'scene',name:'大门',text:'门由白银打造。',facts:{entityType:'PLACE',parentId:'p'}}
  assert.equal(applyFactEdits(scene,'text',edits.slice(0,1),cite('大门由黄铜打造。'),[scene])?.text,'门由黄铜打造。')
})

const remove={field:'aliases',before:'公爵夫人',after:''}
const noble={...subject({gender:'男',occupation:'公爵',aliases:'["老爷", "公爵夫人", "阁下"]'}),name:'程公爵',text:'任职于海港。'}
const wife=cite('那是程太太，公爵夫人，我亲爱的母亲。')
test('669 亲属称谓有明确归属时只移除单一错误别名，不影响剩余顺序和原证据',()=>{
  const next=applyFactEdits(noble,'aliases',[remove],wife,[noble])
  assert.deepEqual(next,{...noble,facts:{...noble.facts,aliases:'["老爷","阁下"]'}})
  assert.equal(noble.facts.aliases,'["老爷", "公爵夫人", "阁下"]')
  const other={...subject(),id:'b',name:'林燕',text:'在港口送行。'}
  const a=subject({aliases:'["林小妹","老林"]'})
  const edit={...remove,before:'林小妹'}
  assert.equal(applyFactEdits(a,'aliases',[edit],cite('林小妹是林燕的别名。'),[a,other])?.facts.aliases,'["老林"]')
  for (const quote of ['林小妹是林舟的别名。','林小妹不是林燕的别名。','林燕说，林小妹正在路上。','林小妹是另一人的别名。']){
    assert.equal(applyFactEdits(a,'aliases',[edit],cite(quote),[a,other]),undefined)
  }
})

test('669 无归属、矛盾、引用、重名、错误别名形式等情况保留原记录',()=>{
  for(const quote of ['公爵夫人。','她见到了公爵夫人。','程公爵也叫公爵夫人。','程公爵不是公爵夫人吗？','公爵夫人是尊称。','这是我的母亲。','这是公爵夫人和我的母亲。']){
    assert.equal(applyFactEdits(noble,'aliases',[remove],cite(quote),[noble]),undefined)
  }
  const variations:Record<string,string>[]=[{gender:'女'},{aliases:'["公爵夫人","公爵夫人"]'},{aliases:'["公爵夫人"'}]
  for(const facts of variations){
    const a={...noble,facts:{...noble.facts,...facts}}
    assert.equal(applyFactEdits(a,'aliases',[remove],wife,[a]),undefined)
  }
  const b={...noble,id:'b',name:'程夫人',facts:{}}
  for (const other of [{...b,name:'公爵夫人'},{...b,facts:{aliases:'["公爵夫人"]'}},{...b,facts:{relationships:'[{"target":"公爵夫人","description":"家人"}]'}}]){
    assert.equal(applyFactEdits(noble,'aliases',[remove],wife,[noble,other]),undefined)
  }
  for(const edits of [[remove,remove],[{...remove,after:'另一人'}],[{...remove,before:'爷'}],[{...remove,before:'老爷'}]]) {
    assert.equal(applyFactEdits(noble,'aliases',edits,wife,[noble]),undefined)
  }
})

test('669 不可将整栏叙述、姓名或多条合并的事实当成一个词替换',()=>{
  const a=subject({personality:'出身水手家庭一直在北港谋生',occupation:'港口督察兼船长'})
  for (const [field,before,after] of [
    ['personality',a.facts.personality,'修士'], ['occupation',a.facts.occupation,'书记'],
    ['text',a.name,'林燕'], ['text','林家长子','商人']
  ]) assert.equal(applyFactEdits(a,field,[{field,before,after}],cite('林燕曾任修士、书记和商人。'),[a]),undefined,before)
  const b=subject({backstory:'他是家里的长子。'})
  assert.equal(applyFactEdits(b,'text',[{field:'text',before:'林家长子',after:'林家次子'}],cite(),[b]),undefined)
})

test('669 引文与本名自述矛盾、称谓为呼语、跨记录的其他引用，都不自动删除',()=>{
  const a={...noble,evidence:cite('程公爵又称公爵夫人。')}
  assert.equal(applyFactEdits(a,'aliases',[remove],wife,[a]),undefined)
  assert.equal(applyFactEdits(noble,'aliases',[remove],cite('公爵夫人，我的母亲今天还没有回来。'),[noble]),undefined)
  const other={...subject({relationships:'[{"target":"程公爵","description":"也称公爵夫人。","characterId":"a"}]'}),id:'x'}
  assert.equal(applyFactEdits(noble,'aliases',[remove],wife,[noble,other]),undefined)
})

test('669 缺少正文的新词和否定或疑问语境不可作为明确正证',()=>{
  const a=subject()
  for (const q of ['林舟是次子吗？','林舟绝不是次子。','次子','他也许是次子。']) {
    assert.equal(applyFactEdits(a,'text',[rank('text')],cite(q),[a]),undefined,q)
  }
})

test('669 关联旧值仍在不可编辑的档案或引文中时保留异议',()=>{
  for(const [field,value] of [['relationships','[{"target":"林母","description":"他是她的长子。"}]'],
    ['arcStages','[{"name":"长子远行"}]'],['sampleDialogue','“我是家里的长子。”']]){
    const a=subject({[field]:value})
    assert.equal(applyFactEdits(a,'text',[rank('text')],cite(),[a]),undefined,field)
  }
})

test('669 跨证据的别名归属不唯一不可移除',()=>{
  const a=subject({aliases:'["林小妹"]'})
  const others=['林燕','林莺'].map((name,i)=>({...subject(),id:'b'+i,name}))
  const proof=others.map((b,i)=>({unitId:'u'+i,quote:'林小妹是'+b.name+'的别名。'}))
  assert.equal(applyFactEdits(a,'aliases',[{...remove,before:'林小妹'}],proof,[a,...others]),undefined)
})

test('669 排行须由原文同一分句明确归于本角色，不得把另一人的排行或被否定的称谓当成正证',()=>{
  const a={...subject(),name:'甲乙',text:'甲乙是家中长子。'}
  for (const quote of ['张明是家中次子。','甲乙是家中长子，张明是次子。','甲乙不是家中次子。','甲乙并非家中次子。',
    '甲乙的弟弟是家中次子。','张甲乙是家中次子。','甲乙说张明是次子。','甲乙和张明是次子。',
    '甲乙是次子的老师。','甲乙是林家次子继承制的支持者。','甲乙是林家长子而王明是张家次子。','甲乙遇到次子。','甲乙是次子吗？',
    '传闻，甲乙是家中次子。','甲乙很可能是次子。','甲乙据说是次子。','甲乙应该是家中次子。','假如甲乙是家中次子。',
    '甲乙是家中次子，这种说法不对。','甲乙是家中次子。这个说法是错的。','甲乙是家中次子。后来证实这只是谣言。']){
    assert.equal(applyFactEdits(a,'text',[rank('text')],cite(quote),[a]),undefined,quote)
    assert.equal(hasFactWitness(a,'次子',cite(quote)),false,quote)
  }
  const positive='甲乙是家中次子。'
  assert.equal(hasFactWitness(a,'次子',[...cite(positive),...cite('甲乙并非次子。')]),false)
  for (const quote of [positive,'大哥出海。甲乙是林家的次子。','甲乙是家中次子，张明是长子。']) {
    assert.equal(hasFactWitness(a,'次子',cite(quote)),true,quote)
    assert.equal(applyFactEdits(a,'text',[rank('text')],cite(quote),[a])?.text,'甲乙是家中次子。')
  }
})

test('669 其他词语也须同一主体直接见证，避免把他人陈述、推断及误报当成角色身份',()=>{
  const a=subject()
  for (const quote of ['张明是一名水手。','林舟说，张明是一名水手。','林舟的哥哥是一名水手。','听说，林舟是水手。',
    '林舟不是一名水手。','林舟以为张明是水手。','林舟是水手。那只是个误会。','林舟的水手出海了。','林舟是个水手的朋友。','林舟的哥哥遇到水手。','林舟遇见的张明是水手。','林舟是水手们的朋友。']){
    assert.equal(hasFactWitness(a,'水手',cite(quote)),false,quote)
  }
  assert.equal(hasFactWitness(a,'水手',cite('林舟是一名水手。')),true)
  assert.equal(hasFactWitness(a,'青铜',cite('林舟在港口拾起青铜钥匙。')),true)
  assert.equal(hasFactWitness(a,'主教级',cite('在林舟这位主教级的船长眼里。')),true)
  assert.equal(hasFactWitness(a,'非凡者',cite('林舟是非凡者。')),true)
})

test('669 否定、传言、错误主体和不匹配的配偶称谓不能据以移除别名',()=>{
  const a=subject({aliases:'["朱红"]'}),b={...subject(),id:'b',name:'王明'}
  const edit={...remove,before:'朱红'}
  for(const q of ['朱红是王明的别名，这种说法不对。','朱红是王明的别名，但此说法未经证实。','朱红是王明的别名，后来才发现是误传。','有人猜测，朱红是王明的别名。','小朱红是王明的别名。','朱红是王明的别名吗？']){
    assert.equal(applyFactEdits(a,'aliases',[edit],cite(q),[a,b]),undefined,q)
  }
  for(const q of ['那是林太太，公爵夫人，我亲爱的母亲。','传闻那是程太太，公爵夫人，我亲爱的母亲。','那是程太太，公爵夫人，我亲爱的母亲。这话是假的。',
    '那是程太太，公爵夫人，我亲爱的父亲。','公爵夫人，我的母亲。','程太太见到了公爵夫人，我的母亲。']){
    assert.equal(applyFactEdits(noble,'aliases',[remove],cite(q),[noble]),undefined,q)
  }
  assert.equal(applyFactEdits(noble,'aliases',[remove],cite('这是程太太，公爵夫人，我亲爱妈妈的位置。'),[noble])?.facts.aliases,'["老爷","阁下"]')
})

test('669 不允许把独立的其他属性或概括整栏一并删除',()=>{
  const a=subject({appearance:'白发蓝眼',occupation:'水手'})
  const edit={field:'appearance',before:'白发蓝眼',after:'黑发'}
  for(const appearance of ['白发蓝眼','白发蓝眼。','**白发蓝眼**','他白发蓝眼。']) {
    const b=subject({appearance})
    assert.equal(applyFactEdits(b,'appearance',[edit],cite('林舟是黑发。'),[b]),undefined,appearance)
  }
  assert.equal(applyFactEdits(a,'appearance',[{...edit,before:'白发'}],cite('林舟是黑发。'),[a])?.facts.appearance,'黑发蓝眼')
  assert.equal(applyFactEdits(a,'occupation',[{field:'occupation',before:'水手',after:'船长'}],cite('林舟是船长。'),[a])?.facts.occupation,'船长')
})
