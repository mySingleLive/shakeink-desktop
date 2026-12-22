import {test} from 'node:test'
import assert from 'node:assert/strict'
import {failedCharacterSample} from '../../scripts/verify-import-character-probe'
test('654 samples only selected prior failures, once per entity',()=>{
 const rows=Array.from({length:10},(_,i)=>({kind:'entity',candidateId:String(i),state:'done',attempts:i===0?0:1}))
 const selected=new Set(rows.slice(0,-1).map(t=>t.candidateId))
 assert.deepEqual(failedCharacterSample(rows,selected,4).map(t=>t.candidateId),['1','3','5','7'])
 for(const n of [0,9,1.5,21])assert.throws(()=>failedCharacterSample(rows,selected,n))
 assert.throws(()=>failedCharacterSample([...rows,rows[1]],selected,2))
})
