import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,realpath,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fixture,source,toStep,toTree} from '../helpers/novel-import-wizard-fixture'
import {Workspaces} from '../../desktop/service/workspaces'
import {loadDatabaseSeed} from '../../desktop/service/database/seed'
import {publishNovelImport} from '../../desktop/service/novel-import-publish'
import {prisma} from '../../src/lib/db'

const cases=[
 {name:'无标题',body:'雨落在屋顶。\n\n巷口传来脚步声。',titles:['未分章正文'],parents:[[]],texts:['雨落在屋顶。\n\n巷口传来脚步声。']},
 {name:'单层',body:'第一章 早晨\n风过树梢。\n第二章 黄昏\n云渐散去。',titles:['第一章 早晨','第二章 黄昏'],parents:[[],[]],texts:['风过树梢。','云渐散去。']},
 {name:'卷目',body:'第一卷 山间\n第一目 初雪\n雪压松枝。\n第二目 初晴\n冰凌融化。',titles:['第一目 初雪','第二目 初晴'],parents:[['第一卷 山间'],['第一卷 山间']],texts:['雪压松枝。','冰凌融化。']},
 {name:'章回',body:'第一章 春\n第一回 开门\n燕子飞进来。\n第二回 送客\n人们归家。\n第二章 夏\n第一回 雷雨\n雨打窗台。',titles:['第一回 开门','第二回 送客','第一回 雷雨'],parents:[['第一章 春'],['第一章 春'],['第二章 夏']],texts:['燕子飞进来。','人们归家。','雨打窗台。']},
 {name:'同名内层和部分选择',body:'第一部 东\r\n第一卷 旅程\r\n第一章 晨\r\n未选择的段落。\r\n第二章 夜\r\n桥头有人。\r\n第二部 西\r\n第一卷 旅程\r\n第一章 冬\r\n船开向远方。',titles:['第一章 晨','第二章 夜','第一章 冬'],parents:[['第一部 东','第一卷 旅程'],['第一部 东','第一卷 旅程'],['第二部 西','第一卷 旅程']],select:[1,2],texts:['桥头有人。','船开向远方。']},
 {name:'部篇章',body:'# 第一部 故土\n## 第一篇 舟\n### 第一章 归来\n客船靠岸。\n## 第二篇 山\n### 第一章 登高\n溪水潺潺。',titles:['第一章 归来','第一章 登高'],parents:[['第一部 故土','第一篇 舟'],['第一部 故土','第二篇 山']],texts:['客船靠岸。','溪水潺潺。']},
]
for(const sample of cases)test('707 导入、保存、读回 '+sample.name,{timeout:90000},async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'hierarchy-707-')))
 const f=await fixture([source(sample.body,sample.body.startsWith('#')?'正文.md':'正文.txt','f-body')])
 const seed=await loadDatabaseSeed(resolve('prisma/empty-database.json'))
 const open=async()=>{const works=new Workspaces(root,resolve('prisma/migrations'),seed);await works.initialize();return works}
 let works:Workspaces|undefined
 try{
  const tree=await toTree(f,{selected:['body'],infer:false})
  assert.equal(tree.wizard?.step,'tree',tree.error)
  const rows=tree.wizard!.structure!
  assert.deepEqual(rows.map(c=>c.title),sample.titles)
  assert.deepEqual(rows.map(c=>c.parents?.map(p=>p.title)),sample.parents)
  assert.deepEqual(tree.chapters.map(c=>c.parents),rows.map(c=>c.parents))
  assert.equal((await f.journal()).chapters.map(c=>c.content).join(''),sample.body)
  if(sample.select)await f.act('wizard-select-chapters',{indices:sample.select})
  works=await open()
  f.options.publish=input=>publishNovelImport(works!,input)
  await f.act('wizard-next')
  const verify=await toStep(f,'verify')
  const selected=sample.select??rows.map((_,i)=>i)
  assert.deepEqual(verify.chapters.map(c=>c.parents),selected.map(i=>rows[i].parents))
  await f.act('wizard-next')
  const done=await f.settle()
  assert.equal(done.phase,'completed',done.error)
  const {workId,novelId}=done.publication!
  await works.close();works=await open()
  await works.run(workId!,async()=>{
   const {withManuscriptPaths}=await import('../../desktop/service/manuscript-paths')
   const saved=await prisma.volume.findMany({where:{novelId},orderBy:{index:'asc'},include:{chapters:{orderBy:{index:'asc'}}}})
   const volumes=await withManuscriptPaths(novelId!,saved)
   assert.deepEqual(volumes.flatMap(v=>v.chapters.map(()=>v.parents)),selected.map(i=>rows[i].parents))
   assert.deepEqual(volumes.flatMap(v=>v.chapters.map(c=>c.title)),selected.map(i=>sample.titles[i]))
   assert.deepEqual(volumes.flatMap(v=>v.chapters.map(c=>c.content)),sample.texts)
   assert.equal((await withManuscriptPaths(novelId!,[{...saved[0],title:'作者更名'}]))[0].parents,undefined)
   if(sample.name==='单层'){
    await prisma.contentVersion.deleteMany({where:{targetType:'NOVEL_IMPORT_STRUCTURE',targetId:novelId}})
    const old={...saved[0],title:'导入内容'}
    assert.deepEqual((await withManuscriptPaths(novelId!,[old]))[0].parents,[])
    await prisma.contentVersion.deleteMany({where:{targetType:'NOVEL_IMPORT',targetId:novelId}})
    assert.equal((await withManuscriptPaths(novelId!,[old]))[0].parents,undefined)
   }
  })
 }finally{await works?.close();await f.dispose();await rm(root,{recursive:true,force:true})}
})
