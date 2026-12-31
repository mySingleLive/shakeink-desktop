import assert from 'node:assert/strict'
import {afterEach, test} from 'node:test'
import type {ImportAction, ImportResponse, ImportView} from '../../desktop/shared/novel-import'
import {
  mutateNovelRecognition, needsNovelImportCloseConfirmation, refreshNovelRecognition,
  useNovelImportStore as store,
} from '../../src/lib/desktop/novel-import'

const original=globalThis.window
const start={type:'classify',mode:'ai',consent:true} as const
const key='a'.repeat(64)
const runId='95b27aaa-179b-499f-9426-18a2c151ab57'
const recognition={state:'running',stage:'classify',runId,total:12,done:0,elapsedMs:50,lastProgressAt:1} as const
function initial(over:Partial<ImportView>={}):ImportView{
  return {
    id:'41d43193-6292-46b4-b943-0c36a182a8d1',revision:4,phase:'source',steps:[],recognitionModelKey:key,
    wizard:{step:'kinds',stepState:{kinds:'waiting'},tasks:[]},...over,
  } as ImportView
}
function setup(view:ImportView,novelImport:(action:ImportAction)=>Promise<ImportResponse>){
  Object.assign(globalThis,{window:{desktop:{novelImport}}})
  store.setState({view,open:true,screen:view.phase,error:null,busy:0})
}
afterEach(()=>{
  store.setState(store.getInitialState(),true)
  Object.assign(globalThis,{window:original})
})

test('R07/R09 never upgrade queued permission to a newer model, version or session',async()=>{
  for(const changed of [initial({recognitionModelKey:'b'.repeat(64)}),initial({revision:5,recognitionModelKey:'b'.repeat(64)}),
    initial({revision:5}),initial({id:'replacement'})]){
    const view=initial(),sent:ImportAction[]=[]
    setup(view,async action=>{sent.push(action);return {view}})
    const result=mutateNovelRecognition(view,start)
    store.setState({view:changed})
    assert.equal(await result,null)
    assert.deepEqual(sent,[])
    if(changed.id!==view.id)assert.equal(store.getState().error,null)
    if(changed.recognitionModelKey!==key)assert.match(store.getState().error??'',/模型/)
  }
})

test('R07/R09 failed actions release controls even if the fallback status query stalls',async()=>{
  const view=initial()
  const query=Promise.withResolvers<ImportResponse>()
  const entered=Promise.withResolvers<void>()
  setup(view,async action=>{
    if(action.type!=='current')throw Error('请核对模型')
    entered.resolve()
    return query.promise
  })
  const pending=mutateNovelRecognition(view,start)
  await entered.promise
  try{
    assert.equal(store.getState().busy,0)
    assert.equal(store.getState().error,'请核对模型')
  }finally{
    query.resolve({view})
    await pending
  }
})

test('R07/R09 send exactly the displayed model and source revision, ignore late responses and failures',async()=>{
  for(const fail of [false,true]){
    const view=initial(),other=initial({id:'replacement'})
    const entered=Promise.withResolvers<void>(),result=Promise.withResolvers<ImportResponse>()
    const sent:ImportAction[]=[]
    setup(view,async action=>{sent.push(action);entered.resolve();return result.promise})
    const pending=mutateNovelRecognition(view,start)
    await entered.promise
    store.setState({view:other,error:'另一个导入的错误'})
    if(fail)result.reject(Error('迟到失败'))
    else result.resolve({view:initial({revision:6})})
    assert.equal(await pending,null)
    assert.deepEqual(sent,[{...start,id:view.id,revision:view.revision,modelKey:key}])
    assert.equal(store.getState().view,other)
    assert.equal(store.getState().error,'另一个导入的错误')
    assert.equal(store.getState().busy,0)
  }
})

test('R07/R09 pause follows a progress checkpoint but never crosses a restart or step change',async()=>{
  const view=initial({phase:'recognizing',recognition})
  const next=initial({phase:'recognizing',recognition:{...recognition,done:4},revision:5})
  const sent:ImportAction[]=[]
  setup(view,async action=>{sent.push(action);return {view:next}})
  for(const other of [initial({phase:'recognizing',recognition:{...recognition,runId:'other'}}),
    initial({wizard:{...view.wizard!,step:'detect-struct'},phase:'recognizing',recognition}),
    initial({phase:'select',revision:5})]){
    store.setState({view})
    const result=mutateNovelRecognition(view,{type:'pause'})
    store.setState({view:other})
    assert.equal(await result,null)
  }
  assert.deepEqual(sent,[])
  store.setState({view})
  const result=mutateNovelRecognition(view,{type:'pause'})
  store.setState({view:next})
  assert.ok(await result)
  assert.deepEqual(sent,[{type:'pause',id:view.id,revision:5,recognitionRunId:runId}])
})

test('R07/R09 refresh is silent and cannot overwrite pushes, newer same-revision settings or another session',async()=>{
  const view=initial()
  for(const other of [initial({id:'replacement'}),initial({revision:5}),initial({recognitionModelKey:'b'.repeat(64)}),
    initial({wizard:{...view.wizard!,step:'tree'}})]){
    const answer=Promise.withResolvers<ImportResponse>()
    setup(view,async ()=>answer.promise)
    const update=refreshNovelRecognition(view.id)
    assert.equal(store.getState().busy,0)
    store.setState({view:other,error:'真实错误'})
    answer.resolve({view})
    assert.equal(await update,false)
    assert.equal(store.getState().view,other)
    assert.equal(store.getState().error,'真实错误')
  }
})

test('R07/R09 partial or failed recognition progress needs explicit confirmation before deletion',()=>{
  for(const state of ['failed','uncertain','timeout','paused','pausing'] as const)
    assert.equal(needsNovelImportCloseConfirmation(initial({phase:'failed',recognition:{...recognition,state}})),true)
  assert.equal(needsNovelImportCloseConfirmation(initial()),false)
})

test('R09 未返回的查询有时限，可再次刷新，迟到响应无效',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const view=initial(),answer=Promise.withResolvers<ImportResponse>()
  let calls=0
  const next=initial({revision:6})
  setup(view,async()=>++calls===1?answer.promise:{view:next})
  const lost=refreshNovelRecognition(view.id)
  t.mock.timers.tick(10000)
  assert.equal(await lost,false)
  assert.ok(await refreshNovelRecognition(view.id))
  answer.resolve({view:initial({revision:7})})
  await new Promise<void>(resolve=>setImmediate(resolve))
  assert.equal(store.getState().view,next)
})
