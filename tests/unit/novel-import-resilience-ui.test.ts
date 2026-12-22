import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wizardStageText, wizardTaskSummary, wizardTreeRows, wizardState } from '../../src/lib/desktop/novel-import-wizard'
import type { WizardTask } from '../../desktop/shared/novel-import-wizard'

test('v4 totals separate ready, running, retry delay, retrying and terminal tasks', () => {
 const tasks: WizardTask[] = (['waiting','running','waiting','running','done','failed','skipped'] as const).map((state,i)=>({
  id:String(i), state, attempts:i===0?0:1, kind:'entity', batchId:i, ...(i===2?{retryAt:123,autoRetries:1}:i===3?{autoRetries:2}:{})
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
