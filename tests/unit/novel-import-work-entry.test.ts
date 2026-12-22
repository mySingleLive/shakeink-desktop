import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,realpath,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {NovelImportController} from '../../desktop/main/novel-import'
import {importHash} from '../../desktop/core/novel-import'
import {importActionSchema,type ImportFile,type ImportModel} from '../../desktop/shared/novel-import'
import type {ImportSourceGrant} from '../../desktop/main/novel-import-files'

const model:ImportModel={id:'text',name:'受控文本模型',modelId:'synthetic',endpoint:'https://model.invalid/v1',authRevision:1,contextWindow:16000}
const text='第一章\n沈砚十七岁。'
const file:ImportFile={id:'f',name:'正文.txt',path:'/private/tmp/we-sources/正文.txt',format:'txt',bytes:Buffer.byteLength(text),hash:importHash(text),text,included:true}
const grant={path:'/private/tmp/we-sources',proof:{device:'1',inode:'2',size:'0',mtime:'0'},directory:true,ancestors:[]} as unknown as ImportSourceGrant
const entry='3b0c7f2e-1d4a-4c8e-9f6b-2a5d7e9c1b30'

async function fixture(extra:Record<string,unknown>={}){
 const root=await realpath(await mkdtemp(join(tmpdir(),'we-import-')))
 const calls={picker:0,entry:[] as string[],consumed:[] as string[],scanned:[] as unknown[]}
 const options:any={root,choose:async()=>{calls.picker++;return null},chooseTarget:async()=>null,protectedDirectories:async()=>[],models:async()=>({text:model}),
  scan:async(paths:string[],opts:{grants?:ImportSourceGrant[]})=>{calls.scanned.push({paths,grants:opts.grants});return [structuredClone(file)]},verifySources:async()=>{},
  ai:async()=>({notFound:true}),cancelAi:async()=>{},publish:async()=>{throw Error('unused')},
  entrySource:async(id:string)=>{calls.entry.push(id);return [grant]},entryConsumed:(id:string)=>calls.consumed.push(id),...extra}
 const controller=new NovelImportController(options);await controller.initialize()
 return {controller,calls,options,async dispose(){await controller.close().catch(()=>undefined);await rm(root,{recursive:true,force:true})}}
}

test('WE-41/114 schema: entry choose needs a uuid and a title and excludes picker fields',()=>{
 assert.equal(importActionSchema.safeParse({type:'choose',entry,title:'青崖剑录'}).success,true)
 assert.equal(importActionSchema.safeParse({type:'choose',entry:'x',title:'a'}).success,false)
 assert.equal(importActionSchema.safeParse({type:'choose',entry,title:'  '}).success,false)
 assert.equal(importActionSchema.safeParse({type:'choose',entry,title:'a',append:true}).success,true)
 assert.equal(importActionSchema.safeParse({type:'choose',entry,title:'a',mode:'files',append:true}).success,false)
 assert.equal(importActionSchema.safeParse({type:'choose',entry,title:'a',mode:'folder'}).success,false)
 assert.equal(importActionSchema.safeParse({type:'choose',title:'a'}).success,false)
 assert.equal(importActionSchema.safeParse({type:'choose',mode:'files'}).success,true)
})

test('v4 appends an authorized drop only while choosing files and preserves the work title',async()=>{
 const extra='第二章\n到了山顶。'
 const f=await fixture({wizard:true})
 const append=importActionSchema.parse({type:'choose',entry,title:'追加文稿',append:true})
 try{
  await assert.rejects(f.controller.act(append),/当前不能添加来源/)
  assert.deepEqual(f.calls.consumed,[])
  await f.controller.act({type:'choose',entry,title:'第一部'})
  f.options.scan=async(paths:string[],opts:{grants?:ImportSourceGrant[]})=>{f.calls.scanned.push({paths,grants:opts.grants});return [{...file,id:'second',name:'补充.txt',path:'/private/tmp/we-sources/补充.txt',text:extra,hash:importHash(extra),bytes:Buffer.byteLength(extra)}]}
  const action=await f.controller.act(append)
  assert.equal(action.view?.title,'第一部')
  assert.equal(action.view?.files.length,2)
  assert.deepEqual(f.calls.consumed,[entry,entry])
  assert.deepEqual(f.calls.scanned.at(-1),{paths:[grant.path],grants:[grant]})
  await f.controller.act({type:'wizard-next',id:action.view!.id,revision:action.view!.revision})
  await assert.rejects(f.controller.act(append),/当前不能添加来源/)
  assert.equal(f.calls.consumed.length,2)
 }finally{await f.dispose()}
})

test('WD-28 the entry hands over every grant, one per path',async()=>{
 const second={path:'/private/tmp/we-sources/正文2.txt',proof:{device:'1',inode:'3',size:'0',mtime:'0'},directory:false,ancestors:[]} as unknown as ImportSourceGrant
 const f=await fixture({entrySource:async(id:string)=>[grant,second]});try{
  await f.controller.act(importActionSchema.parse({type:'choose',entry,title:'青崖剑录'}))
  assert.deepEqual(f.calls.scanned,[{paths:[grant.path,second.path],grants:[grant,second]}])
 }finally{await f.dispose()}
})

test('WE-42/43 entry choose skips the picker, scans the verified grant and uses the dialog title',async()=>{
 const f=await fixture();try{
  const response=await f.controller.act(importActionSchema.parse({type:'choose',entry,title:'青崖剑录'}))
  assert.equal(f.calls.picker,0)
  assert.deepEqual(f.calls.entry,[entry])
  assert.deepEqual(f.calls.consumed,[entry])
  assert.deepEqual(f.calls.scanned,[{paths:[grant.path],grants:[grant]}])
  assert.equal(response.view?.title,'青崖剑录')
  assert.equal(response.view?.phase,'source')
 }finally{await f.dispose()}
})

test('WE-44 an unfinished import blocks the entry and leaves it unconsumed',async()=>{
 const f=await fixture();try{
  await f.controller.act({type:'choose',entry,title:'第一部'})
  await assert.rejects(f.controller.act({type:'choose',entry,title:'第二部'}),/已有未完成的导入，请先删除/)
  assert.deepEqual(f.calls.consumed,[entry])
  assert.equal(f.calls.entry.length,1)
 }finally{await f.dispose()}
})

test('a failing entry grant does not create a session',async()=>{
 const f=await fixture({entrySource:async()=>{throw Object.assign(Error('所选文件夹的内容已变化，请重新选择。'),{code:'WORK_ENTRY_CHANGED'})}});try{
  await assert.rejects(f.controller.act({type:'choose',entry,title:'a'}),/已变化/)
  assert.equal((await f.controller.act({type:'current'})).view,null)
 }finally{await f.dispose()}
})

test('code review 625 #6: a failed read still releases the handed folder',async()=>{
 const f=await fixture({scan:async()=>[]});try{
  await assert.rejects(f.controller.act({type:'choose',entry,title:'a'}),/没有可导入的文本文件/)
  assert.deepEqual(f.calls.consumed,[entry])
 }finally{await f.dispose()}
})

test('the ordinary picker path keeps the first file name as title',async()=>{
 const f=await fixture({choose:async()=>['/private/tmp/we-sources']});try{
  assert.equal((await f.controller.act({type:'choose',mode:'files'})).view?.title,'正文')
 }finally{await f.dispose()}
})
