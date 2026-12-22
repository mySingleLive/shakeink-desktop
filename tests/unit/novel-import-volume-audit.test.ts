import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,stat,realpath,rm} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {inspectField,inspectMarkdown,markdownSummary,waitForAuditResult} from '../../scripts/audit-volume-markdown'
import {auditCharacterWriting,verifyVolumeStorage,compareChapterText} from '../../scripts/verify-import-volume-storage'
import {Workspaces} from '../../desktop/service/workspaces'
import {loadDatabaseSeed} from '../../desktop/service/database/seed'
import {publishNovelImport} from '../../desktop/service/novel-import-publish'
import {importPlanHash} from '../../desktop/core/novel-import'
import type {ImportSession} from '../../desktop/shared/novel-import'

test('668 character audit counts visible formats separately and rejects a heading alone',()=>{
 const summary=auditCharacterWriting([
  {bio:'船工',personality:'## 过往\n\n- **冬夜**救过水手。'},
  {bio:'引航员',personality:'## 合成标题'},
  {bio:'𠮷'.repeat(80),personality:'## 选择\n\n> **守信**是他的原则。'},
  {bio:'拒'.repeat(81),personality:'## 过往\n\n- **他说过要留下。**他说完就走。'},
 ])
 assert.deepEqual(summary.bio,{min:2,median:41.5,max:81})
 assert.deepEqual([summary.plain,summary.valid,summary.rich,summary.headings,summary.strong,summary.lists,summary.quotes],[3,2,2,4,2,2,1])
 assert.ok(!JSON.stringify(summary).includes('合成标题'))
})

test('651 independent chapter check retains literal backslashes and only undoes prose block escaping',()=>{
 const source='第一部 合成\r\n第一章 初\r\n# 开篇\r\n　　路径 A\\B\r\n第二章 终\r\n😀。\r\n第一部总结\r\n尾注'
 const counts=(body:string)=>compareChapterText(source,[{content:body},{content:'😀。'}])
 assert.deepEqual(counts('\\# 开篇\n\n路径 A\\B'),{originals:1,escaped:2,independent:2})
 assert.equal(counts('\\# 开篇\n\n路径 AB').escaped,1)
 assert.equal(counts('\\# 开篇\n\n路径 A\\B\\').escaped,1)
 assert.equal(counts('\\# 开篇\n\n路径 A\\B 丢').escaped,1)
})

test('651 Markdown metrics count GFM format and detect unclosed fences without returning source',async()=>{
 const text='# 概况\n\n## 角色\n\n**示例** *测试*\n\n|列|\n|---|\n|合成专用标记|\n\n- 事项'
 const metrics=await inspectMarkdown({character:[text,text],item:['~~~js\nlet a=1'],theme:[]})
 const c=metrics.character
 assert.deepEqual([c.total,c.unique,c.hierarchy,c.strong,c.italic,c.table,c.list],[2,1,2,2,2,2,2])
 assert.equal(metrics.item.unclosed,1)
 assert.equal(inspectField('````text\n```\n````').unclosed,false)
 assert.equal(inspectField('```html\n<img src="placeholder">\n```').leakedMarkup,false)
 assert.equal(inspectField('<img src="x">').leakedMarkup,true)
 assert.equal(markdownSummary(metrics).unclosed,1)
 assert.equal(JSON.stringify(metrics).includes('合成专用标记'),false)
})

test('651 a stalled renderer cannot hold the audit indefinitely',{timeout:1000},async()=>{
 assert.equal(await waitForAuditResult(new Promise<string>(()=>{}),10),undefined)
 assert.equal(await waitForAuditResult(Promise.resolve('rendered'),10000),'rendered')
})

// Prepare an entirely synthetic first volume and publish it through the actual PGlite writer.
test('651 reopens all 213 synthetic chapters, separates chapter summaries from narrative and emits counts only',{timeout:150000},async()=>{
 const temp=await realpath(await mkdtemp(join(tmpdir(),'shakeink-651-storage-')))
 const root=join(temp,'data'),target=join(temp,'work'),path=join(temp,'source.txt')
 await mkdir(root);await mkdir(target)
 const works=new Workspaces(root,resolve('prisma/migrations'),await loadDatabaseSeed(resolve('prisma/empty-database.json')))
 try{
  await works.initialize()
  const id=randomUUID(),now=new Date().toISOString()
  let text=''
  const chapters=Array.from({length:213},(_,i)=>{
   const title='第'+(i+1)+'章 合成示例',start=text.length,content=title+'\r\n# 合成专用标记'+i+'。\r\n　　A\\B 😀。\r\n'
   text+=content
   return {id:'chapter-'+i,title,start,end:text.length,content,...(i===0?{outline:'**合成** · 摘要'}:{})}
  })
  await writeFile(path,text)
  const snapshot:ImportSession={version:1,id,revision:1,phase:'publishing',title:'合成验收',files:[{id:'f',name:'source.txt',path,format:'txt',bytes:Buffer.byteLength(text),hash:createHash('sha256').update(text).digest('hex'),text,included:true}],units:[{id:'u',fileId:'f',start:0,end:text.length,text,kind:'body'}],selected:['body'],targets:[],infer:false,artifacts:[{id:'item-x',kind:'item',origin:'confirmed',name:'合成物品',facts:{},text:'**合成专用标记**',evidence:[],sourceUnitIds:[]}],conflicts:[],patches:[],originalProse:text,workingProse:text,workingRevision:0,chapters,steps:[],coverage:{body:['u']},notFound:[],epoch:1,createdAt:now,updatedAt:now,decisions:[],publication:{requestId:id}}
  // Full offline run is opt-in so the ordinary unit suite needs no graphical host.
  const withChrome=process.env.SHAKEINK_AUDIT_SYNTHETIC_CHROME==='1'
  if(withChrome)snapshot.artifacts[0].text+='\n\n'+[
   'flowchart LR\nA --> B','mindmap\n  root((A))\n    B','block-beta\ncolumns 2\na["甲"] b["乙"]',
  ].map(s=>'```mermaid\n'+s+'\n```').join('\n\n')
  const info=await stat(target,{bigint:true})
  await publishNovelImport(works,{session:snapshot,selection:{path:target,device:String(info.dev),inode:String(info.ino)},importHash:importPlanHash(snapshot)})
  await works.close()
  const events:Record<string,object>={}
  const run=(source:string)=>verifyVolumeStorage(root,target,snapshot,source,(event,data)=>{events[event]=data})
  await run(text)
  assert.equal(JSON.stringify(events).includes('合成专用标记'),false)
  assert.equal(JSON.stringify(events).includes(temp),false)
  const data=events.stored as {matches:number;escaped:number;deposited:Record<string,number>}
  assert.deepEqual([data.matches,data.escaped,data.deposited.item,data.deposited.outline,data.deposited.narrative],[213,213,1,1,0])
  const md=events.markdown as {metrics:Record<string,Record<string,number>>}
  assert.equal(md.metrics.item.strong,1)
  assert.equal(md.metrics.narrative.total,0)
  if(withChrome)assert.deepEqual([md.metrics.item.diagrams,md.metrics.item.rendered],[3,3])
  await assert.rejects(run(text.replace('A\\B','AB')),/storage mismatch/)
 }finally{
  await works.close()
  await rm(temp,{recursive:true,force:true})
 }
})
