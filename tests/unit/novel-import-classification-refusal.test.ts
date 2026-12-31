import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importServiceRejection} from '../../desktop/core/novel-import-runtime-proof'
import {generateImportAiJson,runImportAi} from '../../desktop/service/novel-import-ai'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import {fixture,model,source} from '../helpers/novel-import-wizard-fixture'

const request:ImportAiRequest={
 operationId:'synthetic',phase:'classify',semanticVersion:1,models:{text:model},artifacts:[],
 units:['山间起了雾。','树下的雪化了。'].map((text,i)=>({id:'synthetic-unit-reference-'+i,fileId:'file',text,start:i*6,end:i*6+text.length,kind:'unknown'}))
}
const context={userId:'synthetic',resolvedModel:{} as Parameters<typeof generateImportAiJson>[1]['resolvedModel']}
const partial='{"classifications":[{"unitId":"s1","kind":"character"}]}'
const payment='模型接口请求失败（HTTP 402）'
function script(...steps:(string|Error)[]){
 const prompts:string[]=[]
 const deps:NonNullable<Parameters<typeof generateImportAiJson>[4]>={generateText:async options=>{
  const step=steps[prompts.length]
  prompts.push('prompt' in options?options.prompt:'')
  if(step instanceof Error)throw step
  assert.equal(typeof step,'string','unexpected generation')
  return {text:step,finishReason:'stop' as const,promptTokens:0,completionTokens:0,cost:0}
 }}
 return {prompts,deps,run:(r=request)=>generateImportAiJson(r,context,new AbortController().signal,'合成测试',deps)}
}

test('709 原始拒绝保留，纠错请求遭拒不能冒充首发失败',async()=>{
 for(const status of [401,402,403,429,500,502,503,504]){
  const denial=Error('模型接口请求失败（HTTP '+status+'）')
  const first=script(denial)
  await assert.rejects(first.run(),e=>e===denial&&!!importServiceRejection(e))
  assert.equal(first.prompts.length,1)
  const second=script(partial,denial)
  await assert.rejects(second.run(),e=>e instanceof Error&&!importServiceRejection(e)&&e.message==='分类结果未通过校验，纠错时'+denial.message)
  assert.equal(second.prompts.length,2)
 }
 for(const [message,reason] of [['Insufficient Balance','模型额度不足'],['Authentication Fails','模型授权失败']]){
  await assert.rejects(script(partial,Error(message)).run(),e=>e instanceof Error&&e.message==='分类结果未通过校验，纠错时'+reason&&!importServiceRejection(e))
 }
})

test('709 纠错超时不恢复为原始拒绝，主动取消仍按取消处理',async()=>{
 for(const timeout of [new DOMException('synthetic','TimeoutError'),Error('模型服务连续 20 秒未返回数据，请稍后继续'),Error('模型未能及时返回识别结果，请重试。')]){
  const check=script('not JSON',timeout)
  await assert.rejects(check.run(),e=>e instanceof Error&&e.message==='分类结果未通过校验，纠错请求超时'&&!importServiceRejection(e))
  assert.equal(check.prompts.length,2)
 }
 const cancelled=new DOMException(payment,'AbortError')
 await assert.rejects(script(partial,cancelled).run(),e=>e===cancelled)
})

test('709 分类纠错成功仍按短编号还原，卷章请求与旧分类的错误保持原样',async()=>{
 const repaired=script(partial,'{"classifications":[{"unitId":"s2","kind":"body"},{"unitId":"s1","kind":"character"}]}')
 const result=await repaired.run()
 assert.deepEqual(result.classifications,[{unitId:request.units[1].id,kind:'body'},{unitId:request.units[0].id,kind:'character'}])
 assert.equal(repaired.prompts.length,2)
 assert.match(repaired.prompts[1],/上一次输出未通过结构校验/u)
 for(const packet of [{...request,semanticVersion:undefined},{...request,intent:'structure' as const}]){
  const denial=Error(payment),other=script('not JSON',denial)
  await assert.rejects(other.run(packet),e=>e===denial)
  assert.equal(other.prompts.length,2)
 }
})

test('709 单次控制器分派内先收到不完整分类再遭拒绝，不能签发本机通过',async()=>{
 const line='渡口的水涨到石阶上，来往的船都靠了岸。少年放下扁担，从怀中取出一个信封，郑重地递给船夫。他说这封信要赶在天黑之前送到对岸，若是迟了，山里的小路便会被积雪盖住。船夫望了望远处的云，默默收起了缆绳。'
 const text=Array.from({length:12},(_,i)=>'☆、'+(i+1)+' 渡口\n\n'+(line.repeat(2)+'\n\n').repeat(12)).join('')
 const generation=script(partial,Error(payment))
 const f=await fixture([source(text,'渡口.txt','file')],async q=>runImportAi(q,new AbortController().signal,{
  resolve:async()=>model,assert:async()=>{},
  generate:(r,_m,signal,prompt)=>generateImportAiJson(r,context,signal,prompt,generation.deps)
 }))
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
  const v=(await f.act('wizard-next')).view!
  await f.act('classify',{mode:'ai',modelKey:v.recognitionModelKey,consent:true})
  const end=await f.settle()
  assert.deepEqual(f.requests.map(r=>r.units.length),[3])
  assert.equal(generation.prompts.length,2)
  assert.equal(end.phase,'failed')
  assert.ok(!end.sourceReady&&!end.localProseNotice)
  assert.equal((await f.journal()).coverage.classify?.length??0,0)
 }finally{await f.dispose()}
})
