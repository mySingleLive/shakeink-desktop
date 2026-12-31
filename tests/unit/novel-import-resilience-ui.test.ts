import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wizardChapterTree, wizardStageText, wizardTaskSummary, wizardTreeRows, wizardState } from '../../src/lib/desktop/novel-import-wizard'
import type { WizardTask } from '../../desktop/shared/novel-import-wizard'

test('707: original offsets separate identical titles and a selected non-first leaf keeps both parents',()=>{
 const path=(start:number)=>[{title:'## 第１部',start},{title:'第一卷',start:start+3}]
 const chapters=[0,0,50,50].map((start,i)=>({title:i%2?'第二回':'第一回',parents:path(start),volume:'internal'}))
 const {nodes,groups,unit,leaves}=wizardChapterTree(chapters,new Set([3]))
 assert.deepEqual(groups,['1 部','1 卷'])
 assert.equal(unit,'回')
 assert.deepEqual(leaves[3],{index:3,name:'第二回',group:'## 第１部 / 第一卷'})
 const rows=wizardTreeRows(nodes,new Set(),node=>node.title==='第二回',true)
 assert.deepEqual(rows.map(row=>[row.depth,row.leaves]),[[0,['1']],[1,['1']],[2,['1']],[0,['3']],[1,['3']],[2,['3']]])
 assert.deepEqual(wizardChapterTree(chapters).groups,['2 部','2 卷'])
})
test('707: absent parent metadata falls back to contiguous named volumes only',()=>{
 const {nodes,groups}=wizardChapterTree([{title:'甲',volume:'同名'},{title:'乙',volume:'同名'},{title:'后记',volume:'占位',parents:[]},{title:'丙',volume:'同名'}])
 assert.deepEqual(groups,['2 卷'])
 assert.deepEqual(wizardTreeRows(nodes,new Set()).map(r=>[r.node.title,r.depth]),[['同名',0],['甲',1],['乙',1],['后记',0],['同名',0],['丙',1]])
})
test('707: a synthetic preface is separate from printed titles, including a genuine 序章',()=>{
 const chapters=[{title:'正文序言',parents:[]},{title:'第一回',parents:[{title:'第一卷',start:20}]},{title:'第二回',parents:[{title:'第一卷',start:20}]}]
 assert.deepEqual(wizardChapterTree(chapters).totals,['序言','1 卷','2 回'])
 assert.deepEqual(wizardChapterTree(chapters,new Set([0])).totals,['序言'])
 assert.deepEqual(wizardChapterTree(chapters,new Set([2])).totals,['1 卷','1 回'])
 assert.deepEqual(wizardChapterTree([{title:'序章'},{title:'第一章'}]).totals,['2 章'])
})

test('v4 totals separate ready, running, retry delay, retrying and terminal tasks', () => {
 const tasks: WizardTask[] = (['waiting','running','waiting','running','done','failed','skipped'] as const).map((state,i)=>({
  id:String(i), state, attempts:i===0?0:i===2?4:i===3?5:1, kind:'entity', batchId:i, ...(i===2?{retryAt:123,autoRetries:4}:i===3?{autoRetries:5}:{})
 }))
 assert.deepEqual(tasks.map(wizardState),['waiting','running','retryWait','retrying','done','failed','skipped'])
 const counts=wizardTaskSummary(tasks)
 assert.deepEqual(counts,{total:7,finished:3,waiting:1,running:1,retryWait:1,retrying:1,done:1,failed:1,skipped:1,paused:0})
 assert.equal(wizardStageText('verify',6,'校验与完成'),'阶段 7 / 7 · 校验与完成 · 第 26 / 27 步')
})
test('v4 world search keeps ancestors, scope of matching leaves and does not mutate the original collapse state',()=>{
 const list=[{id:'A'},{id:'B',parentId:'A'},{id:'C',parentId:'B'},{id:'D',parentId:'B'},{id:'E'}]
 const closed=new Set(['B'])
 const rows=wizardTreeRows(list,closed)
 assert.deepEqual(rows.map(row=>row.node.id),['A','B','E'])
 assert.deepEqual(rows[0].leaves,['C','D'])
 const matches=wizardTreeRows(list,closed,node=>node.id==='D')
 assert.deepEqual(matches.map(row=>[row.node.id,row.depth]),[['A',0],['B',1],['D',2]])
 assert.deepEqual(matches[0].leaves,['D'])
 assert.deepEqual([...closed],['B'])
})
test('v4 matching a world name shows the affected children, matching a batch only shows actual matches',()=>{
 const list=[{id:'world'},{id:'forest',parentId:'world'}]
 const closed=new Set(['world'])
 const match=(item:{id:string})=>item.id==='world'
 assert.equal(wizardTreeRows(list,closed,match).length,1)
 const tree=wizardTreeRows(list,closed,match,true)
 assert.deepEqual(tree[0].leaves,['forest'])
 assert.equal(tree.length,2)
})
