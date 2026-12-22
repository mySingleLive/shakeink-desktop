import assert from 'node:assert/strict'
import test from 'node:test'
import {splitSentenceWorkingUnits} from '../../desktop/core/novel-import'
import {dialogueContext,hasNamedEvidence} from '../../desktop/core/novel-import-character-dialogue'
import {fixture,source,rosterAi,entityResult,toImportChar} from '../helpers/novel-import-wizard-fixture'

const opening='第一章 渡口\n',line='“有人在吗？”'
const body=opening+'雨'.repeat(1000-opening.length-line.length-1)+'。'+line+'林舟听见了敲门声，打开门。'+'街上空无一人。'.repeat(310)
const units=splitSentenceWorkingUnits({id:'working',text:body}).units
const file=source(body,'正文.txt','f-body')
const s={originalProse:body,workingProse:body,files:[file],units:units.map(u=>({...u,fileId:file.id})),
 chapters:[{id:'ch',title:'渡口',start:0,end:body.length,content:body}]}
const names=['林舟'],batch=[units[1]],limits={characters:5000,maxUnits:5}
test('692: a quote at the preceding cut can supply context, never the only evidence for the named listener',()=>{
 assert.equal(dialogueContext(s,units,batch,names,limits),units[0])
 const quote={unitId:units[0].id,quote:line}
 assert.equal(hasNamedEvidence([quote],batch,names),false)
 assert.equal(hasNamedEvidence([{...quote,unitId:units[1].id}],batch,names),false)
 assert.equal(hasNamedEvidence([{unitId:units[0].id,quote:'林舟'}],batch,names),false)
 assert.equal(hasNamedEvidence([quote,{unitId:units[1].id,quote:'林舟听见了'}],batch,names),true)
})
test('692: context cannot cross chapter, physical file, omitted text, revision or request limits',()=>{
 const missing=units.map(u=>({...u,fileId:file.id}))
 missing[1].start++
 for(const change of [{workingProse:'另稿'}, {files:[file,{...file,id:'other'}],units:s.units.map((u,i)=>i?u:{...u,fileId:'other'})},
  {units:missing},{chapters:[{...s.chapters[0],start:1000-line.length+1}]},{chapters:[{...s.chapters[0],end:1001}]}]){
  assert.equal(dialogueContext({...s,...change},units,batch,names,limits),undefined)
 }
 assert.equal(dialogueContext(s,units,batch,names,{...limits,maxUnits:1}),undefined)
 assert.equal(dialogueContext(s,units,batch,names,{...limits,characters:1999}),undefined)
 assert.equal(dialogueContext(s,units,[units[1],units[0]],names,limits),undefined)
 assert.equal(dialogueContext(s,units,batch,['空无一人'],limits),undefined)
 assert.equal(dialogueContext(s,[{...units[0],text:units[0].text.slice(0,-1)+'。'},...units.slice(1)],batch,names,limits),undefined)
})
test('692: ordinary character intake retains named evidence options and the complete preceding speech in one request',async()=>{
 const f=await fixture([file],rosterAi()),base=f.handler()
 f.setAi(async r=>r.intent==='entity'?entityResult(r):base(r))
 try{
  await toImportChar(f);await f.settle()
  const calls=f.requests.filter(r=>r.intent==='entity'&&r.kind==='character')
  assert.equal(calls.length,1)
  assert.equal(calls[0].units.length,2)
  assert.ok(calls[0].units[0].text.endsWith(line))
  assert.ok(calls[0].units[1].text.startsWith(names[0]))
  assert.match(calls[0].instruction!,/仅作上下文/)
  assert.ok(calls[0].entityTarget?.evidenceOptions?.every(e=>e.quote.includes(names[0])))
 }finally{await f.dispose()}
})
test('692: a selected volume inside a larger file has its own offset, and skipped chapters cannot bridge dialogue',()=>{
 const head='上卷序言。',end='下一卷。',whole=head+body+end
 const raw=source(whole,'正文.txt','first')
 const structure=[{start:0,end:head.length},{start:head.length,end:head.length+body.length},{start:head.length+body.length,end:whole.length}]
 const selection={...s,files:[raw],units:splitSentenceWorkingUnits(raw).units,wizard:{structure,grantedChapters:[1]}}
 assert.equal(dialogueContext(selection,units,batch,names,limits),units[0])
 assert.equal(dialogueContext({...selection,wizard:{structure,grantedChapters:[0,2]}},units,batch,names,limits),undefined)
})
test('692: allow a single dialogue line break on either side of a sentence cut, never a paragraph gap',()=>{
 for(const gap of ['\n','\r\n　　','\n\n']){
  for(const offset of [0,gap.length]){
   const text=body.slice(0,1000)+gap+body.slice(1000)
   const cut=1000+offset
   const input=[{...units[0],text:text.slice(0,cut),end:cut},{...units[1],start:cut,text:text.slice(cut),end:text.length}]
   const data={...s,files:[source(text,'正文.txt','working')],units:input,originalProse:text,workingProse:text,chapters:[{...s.chapters[0],content:text,end:text.length}]}
   assert.equal(dialogueContext(data,input,[input[1]],names,limits),gap==='\n\n'?undefined:input[0])
  }
 }
})
