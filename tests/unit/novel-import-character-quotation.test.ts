import assert from 'node:assert/strict'
import {test} from 'node:test'
import {cleanCharacterQuotation} from '../../desktop/core/novel-import-character-quotation'
import type {ImportArtifact,ImportUnit} from '../../desktop/shared/novel-import'

const people=[
 {id:'a',name:'沈砚',aliases:['阿砚']},
 {id:'b',name:'林舟',aliases:['小舟']},
 {id:'c',name:'顾三'},
]
const foreign='我一定会把信送到。'
const own='“我在桥边等你。”“别迟到。”“一路平安。”'
const sample=`“${foreign}”——此处为林舟语；沈砚本人如：${own}`
const tail='</br>（省略标签）'
const text=`林舟拉风箱般喘了几口气道：“好的，但，但${foreign}”沈砚抬起手，答道：${own}`
const unit=(text:string):ImportUnit=>({id:'u',fileId:'f',start:0,end:text.length,text,kind:'body'})
const card=(sampleDialogue=sample):ImportArtifact=>({
 id:'a',kind:'character',name:'沈砚',text:'渡口少年。',origin:'inferred',schema:2,
 facts:{sampleDialogue,aliases:'["阿砚"]',personality:'做事仔细。'},
 sourceUnitIds:['u'],evidence:[{unitId:'u',quote:text}],
})

test('692: remove an explicitly disowned quote only with matching direct speech and keep the three original lines',()=>{
 const input=card(),before=structuredClone(input)
 const cleaned=cleanCharacterQuotation(input,[unit(text)],people)
 assert.deepEqual(cleaned,{...input,facts:{...input.facts,sampleDialogue:own}})
 assert.deepEqual(input,before)
 assert.equal(cleanCharacterQuotation(cleaned,[unit(text)],people),cleaned)
 const aliases=card(sample.replace('林舟语','小舟语').replace('沈砚本人','阿砚本人'))
 assert.equal(cleanCharacterQuotation(aliases,[unit(text)],people).facts.sampleDialogue,own)
 assert.equal(cleanCharacterQuotation(input,[unit('合成背景。'.repeat(10000)+`小舟低声说道：“${foreign}”`)],people).facts.sampleDialogue,own)
})

test('692: keep scenes, reported speech, ambiguous names, missing or shared evidence and unmarked quotations',()=>{
 const input=card()
 for(const source of [
  '', '林舟道：“另一句话。”', `沈砚道：“${foreign}”`, `顾三道：“${foreign}”`,
  `他道：“${foreign}”`, `林舟转述沈砚的话道：“${foreign}”`, `林舟转述道：“${foreign}”`,
  `顾三回忆林舟说：“${foreign}”`, `林舟与顾三齐声道：“${foreign}”`,
  `林舟的父亲道：“${foreign}”`, `林舟学着门童的口吻说：“${foreign}”`,
  `林舟说道：“他曾说过‘${foreign}’”`, `林舟从未说：“${foreign}”`,
  text+`\n沈砚说：“${foreign}”`, text+`\n顾三说：“${foreign}”`,
 ]){
  assert.deepEqual(cleanCharacterQuotation(input,[unit(source)],people),input,source)
 }
 assert.deepEqual(cleanCharacterQuotation(input,[unit(text),unit(`沈砚说：“${foreign}”`)],people),input)
 assert.deepEqual(cleanCharacterQuotation(input,[{...unit(text),kind:'character'}],people),input)
 for(const names of [people.slice(0,1),[...people,{id:'d',name:'林舟'}],[...people,{id:'d',name:'丁',aliases:['沈砚']}]])
  assert.deepEqual(cleanCharacterQuotation(input,[unit(text)],names),input)
 for(const value of [
  own,`“${foreign}”${own}`,`送信时，${sample}`,`${sample}他在等回信。`,`他说：${sample}`,
  sample.replace('林舟语','沈砚语'),sample.replace('沈砚本人','顾三本人'),sample.replace('此处为','此处可能为'),
  `\`${sample}\``,`~~~\n${sample}\n~~~`,
 ]){
  const original=card(value)
  assert.deepEqual(cleanCharacterQuotation(original,[unit(text)],people),original)
 }
})

test('692: trim the exact trailing model note in character prose only, preserving Markdown, code and evidence',()=>{
 const input=card(sample+'\n'+tail)
 input.text+='\r\n'+tail
 input.facts.personality='**果断。**<br>不动声色。\n '+tail
 input.facts.relationships=JSON.stringify([{target:'林舟',description:'测试。\n'+tail,relation:'同窗'}])
 const cleaned=cleanCharacterQuotation(input,[unit(text)],people)
 assert.deepEqual(cleaned,{...input,text:'渡口少年。',facts:{...input.facts,sampleDialogue:own,personality:'**果断。**<br>不动声色。'}})
 for(const line of [
  '前<br>后<BR />', '前\n<br>（省略标签）', '前\n</br>', '前\n（省略标签）',
  '前'+tail,'前\n'+tail+'\n后', '前\n    '+tail,'前\n\t'+tail,
  '示例\n```html\n'+tail,'~~~\n'+tail+'\n~~~','前\n`'+tail+'`',
 ]){
  const original=card(line)
  assert.deepEqual(cleanCharacterQuotation(original,[unit(text)],people),original)
 }
 for(const other of [{...input,origin:'source' as const},{...input,origin:'confirmed' as const},{...input,kind:'scene' as const}])
  assert.equal(cleanCharacterQuotation(other,[unit(text)],people),other)
})

test('692: a single paragraph break after the speaker colon is part of the speech, not a scene break',()=>{
 for(const gap of ['\n　　','\r\n  '])assert.equal(cleanCharacterQuotation(card(),[unit(text.replace('道：','道：'+gap))],people).facts.sampleDialogue,own)
 for(const gap of ['\n\n','\n──\n','\n顾三低声说：'])assert.equal(cleanCharacterQuotation(card(),[unit(text.replace('道：','道：'+gap))],people).facts.sampleDialogue,sample)
})

const family=[{id:'a',name:'方甲'},{id:'b',name:'方乙'},{id:'c',name:'方丙',aliases:['阿丙']}]
const quotation='方甲的弟弟、方乙的哥哥'
const assertion=`方丙明确称其为“${quotation}”。`
const description='二人共同守住老宅；'+assertion
const corpus=[{content:'方甲和方乙守在门口。方丙点了点头。'},{content:'天亮后，两人一同出门。'}]
function related(description:string,relation='哥哥'){
 const rows=[
  {target:'方乙',characterId:'b',description:'两人一起在学堂读书。',relation:'同窗'},
  {target:'方乙',characterId:'b',description,relation},
  {target:'方丙',characterId:'c',description:'曾同游山水。',relation:'旅伴'},
 ]
 return {...card(own),name:'方甲',facts:{relationships:JSON.stringify(rows),habits:'清晨练字。'}}
}

test('692: only a fabricated closing verbatim attribution is removed, preserving duplicates, labels, order and evidence',()=>{
 const original=related(description),before=structuredClone(original)
 const cleaned=cleanCharacterQuotation(original,[],family,corpus)
 assert.deepEqual(cleaned,related('二人共同守住老宅。'))
 assert.deepEqual(original,before)
 assert.equal(cleanCharacterQuotation(cleaned,[],family,corpus),cleaned)
 const alias=related(description.replace('；方丙','。阿丙'))
 assert.deepEqual(cleanCharacterQuotation(alias,[],family,corpus),cleaned)
})

test('692: leave an actual quotation untouched across chapters, punctuation and line wrapping, or without usable source',()=>{
 const input=related(description)
 for(const chapters of [undefined,[],[{content:' \n ……！'}], [...corpus,{content:quotation}],
  [...corpus,{content:'他说：“方甲的弟弟，\r\n　方乙的哥哥。”'}],
  [{content:'方甲的弟弟。'},{content:'\n方乙的哥哥。'}],
 ])assert.equal(cleanCharacterQuotation(input,[],family,chapters),input)
})

test('692: an ambiguous speaker, a paraphrase, ungrounded relation or no substantive remainder keeps the whole description',()=>{
 const input=related(description)
 for(const names of [family.slice(0,2),[...family,{id:'d',name:'方丙'}],
  [...family,{id:'d',name:'丁',aliases:['方丙']}],[...family,{id:'d',name:'方乙'}]])
  assert.equal(cleanCharacterQuotation(input,[],names,corpus),input)
 for(const example of [
  related(assertion),related('关系；'+assertion),related('……；'+assertion),
  related(description,'同伴'),related(description,''),related(description.replace('方丙','方甲')),
  related(description.replace('方丙','方乙')),related(description.replace('明确称其为','转述别人称其为')),
  related(description.replace('明确称其为','或许称其为')),related(description.replace('；','，')),
  related(description+'还有后文。'),related(description.replace('“','').replace('”','')),
  {...input,origin:'source' as const},{...input,origin:'confirmed' as const},
 ])assert.equal(cleanCharacterQuotation(example,[],family,corpus),example)
})
