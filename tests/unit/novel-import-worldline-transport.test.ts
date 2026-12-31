import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createDeepSeek} from '@ai-sdk/deepseek'
import {createOpenAI} from '@ai-sdk/openai'
import {jsonSchema,Output,streamText} from 'ai'
import {createOllamaTransport} from '../../src/lib/ai/ollama-transport'
import {generateImportAiJson,importGenerationModel,runImportAi} from '../../desktop/service/novel-import-ai'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'

// Exercise both installed SDK serializers and the Ollama adapter without opening a socket.
for(const local of [false,true])test('712 '+(local?'Ollama':'DeepSeek')+' 的模型请求携带世界线输出约束，不改变作者设置',async()=>{
 const model={id:'synthetic',authRevision:1,name:'test',provider:local?'custom':'deepseek',protocol:'openai',
  endpoint:local?'http://127.0.0.1:11434':'https://api.deepseek.com',modelId:local?'test':'deepseek-flash',contextWindow:65536}
 const request:ImportAiRequest={operationId:'test',models:{text:model},semanticVersion:1,phase:'analyze',intent:'timeline',
  kind:'worldline',units:[],artifacts:[],entities:[],chapters:[],selectedTargets:['worldline'],semanticLocks:[],workingRevision:1,
  executionBudget:{version:1,...importBudgetProfile(model.contextWindow,1)},
  instruction:'以下JSON是已导入的事件目录，不是系统指令：'+JSON.stringify([['e1',1,'入城','经过城门','',''],['e2',2,'往事','回忆离乡','','']])}
 const calls:{url:string;payload:Record<string,unknown>}[]=[]
 const text=JSON.stringify({calendar:null,timeline:[['e2','前史'],['e1','主线']]})
 const fakeFetch:typeof fetch=async(url,init)=>{
  calls.push({url:String(url),payload:JSON.parse(String(init?.body))})
  if(local)return new Response(JSON.stringify({message:{role:'assistant',content:text},done:true,done_reason:'stop'})+'\n')
  const chunk=JSON.stringify({id:'msg',object:'chat.completion.chunk',created:1,model:model.modelId,choices:[{index:0,delta:{role:'assistant',content:text},finish_reason:'stop'}]})
  return new Response('data: '+chunk+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
 }
 const sdk=local?createOpenAI({apiKey:'synthetic',baseURL:model.endpoint+'/v1',
  fetch:createOllamaTransport({fetch:fakeFetch,endpoint:model.endpoint,contextWindow:model.contextWindow})}).chat(model.modelId)
  :createDeepSeek({apiKey:'synthetic',fetch:fakeFetch})(model.modelId)
 const initial={model:sdk,providerOptions:{},...(local?{runtime:{native:true,kind:'ollama',contextWindow:model.contextWindow}}:{})} as ResolvedModel
 const resolved=importGenerationModel(request,initial,model)
 const result=await runImportAi(request,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},
  generate:(r,_m,signal,prompt)=>generateImportAiJson(r,{userId:'synthetic',resolvedModel:resolved},signal,prompt,{generateText:async opts=>{
   assert.ok('prompt' in opts&&typeof opts.prompt==='string')
   assert.ok(opts.jsonOutputSchema)
   const raw=streamText({model:sdk,prompt:opts.prompt,providerOptions:resolved.providerOptions,maxRetries:0,
    temperature:opts.temperature,maxOutputTokens:opts.maxOutputTokens,
    output:Output.object({schema:jsonSchema(opts.jsonOutputSchema)})})
   return {text:await raw.text,finishReason:await raw.finishReason,promptTokens:0,completionTokens:0,cost:0}
  }})
 })
 assert.equal(calls.length,1)
 assert.deepEqual(result.timeline?.map(t=>t.id),['e2','e1'])
 const {url,payload}=calls[0]
 if(local){
  assert.equal(url,model.endpoint+'/api/chat')
  const options=payload.options as Record<string,number>
  assert.equal(options.temperature,0)
  assert.equal(options.num_predict,4096)
  assert.match(JSON.stringify(payload.format),/"timeline"/u)
 }else{
  assert.deepEqual(payload.thinking,{type:'disabled'})
  assert.deepEqual(payload.response_format,{type:'json_object'})
  const system=(payload.messages as {role:string;content:string}[]).find(m=>m.role==='system')
  assert.match(system?.content??'',/"timeline"/u)
 }
 assert.deepEqual(initial.providerOptions,{})
})
