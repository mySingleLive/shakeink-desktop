import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importHash} from '../../desktop/core/novel-import'
import {levelAddition} from '../../scripts/verify-import-level'
import type {ImportSession} from '../../desktop/shared/novel-import'
const unit={id:'u',text:'仅限合成示例。'}
const a={id:'a',name:'分支',kind:'world',origin:'inferred',facts:{entityType:'SETTING',settingType:'LEVEL_SYSTEM',worldId:'w'},sourceUnitIds:['u'],evidence:[{unitId:'u',quote:unit.text}]}
const task={id:'t',kind:'entity',candidateId:'a',state:'skipped'}
const session={files:[{hash:'verified'}],workingUnits:[unit],artifacts:[],wizard:{tasks:[task],skipped:[{taskId:'t'}],candidates:{world:[{id:'a',name:a.name,selected:true,settingType:'LEVEL_SYSTEM',parentId:'w'}]}}} as unknown as ImportSession
const complete={...session,artifacts:[a],wizard:{...session.wizard,tasks:[{...task,state:'done',resultSha256:importHash(a)}],skipped:[]}} as unknown as ImportSession
test('654 supplement accepts only a single genuine completed match for the same skipped target',()=>{
 const pair=levelAddition(session,complete)
 assert.deepEqual(pair.material,a)
 assert.equal(session.artifacts.length,0)
 assert.equal(session.wizard!.tasks[0].state,'skipped')
 const mutations=[{files:[]},{workingUnits:[]},{artifacts:[]},{artifacts:[a,a]},{artifacts:[{...a,text:'其它'}]},{wizard:session.wizard}]
 for(const patch of mutations)assert.throws(()=>levelAddition(session,{...complete,...patch} as ImportSession))
 assert.throws(()=>levelAddition(complete,complete))
})
