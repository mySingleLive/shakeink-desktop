import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import {importAiPrompt,serializeImportAiPayload,assertImportFixedPromptReserve} from '../../desktop/core/novel-import-ai-payload'
import {model} from '../helpers/novel-import-wizard-fixture'

const text='合成旅人带着旧提灯回到岸边。'
const base:ImportAiRequest={semanticVersion:1,operationId:'contract',phase:'analyze',intent:'entity',kind:'item',
 units:[{id:'u',fileId:'f',start:0,end:text.length,text,kind:'body'}],artifacts:[],models:{text:model},workingRevision:0,
 entities:[{id:'a',kind:'item',name:'提灯'}],entityTarget:{id:'a',aliases:[],evidenceOptions:[{unitId:'u',quote:text}]}}
function fixed(r:ImportAiRequest){
 const data=serializeImportAiPayload(r),prompt=importAiPrompt(r,data)
 assertImportFixedPromptReserve(prompt,data)
 return prompt.replace(data,'')
}
test('656 single item instructs native arrays and keeps unknown fields and other entities out',()=>{
 const p=fixed(base)
 assert.match(p,/aliases、tags、effects.*原生JSON数组/)
 assert.match(p,/description.*2000/)
 assert.match(p,/每项evidence优先引用提供的optionIndex/)
 assert.match(p,/无适用选项.*unitId.*quote/)
 assert.doesNotMatch(p,/须先编码|facts是字符串字典|roleType|chapterIndex|LEVEL_SYSTEM|每个值仍须是字符串/)
 assert.doesNotMatch(fixed({...base,intent:undefined,entityTarget:undefined}),/原生JSON数组/)
})
test('656 selected world container gets only the WORLD contract and explicit source indices',()=>{
 const p=fixed({...base,kind:'world',entities:[{id:'a',kind:'world',name:'世界',entityType:'WORLD'}],entityTarget:{id:'a',aliases:[]}})
 assert.match(p,/entityType.*WORLD/); assert.match(p,/sourceUnitIds.*unitId/)
 assert.match(p,/world-setting-content-contract/)
 assert.doesNotMatch(p,/双层 JSON 转义|level[sS]|LEVEL_SYSTEM|roleType|tropeKind|factions/)
})
test('656 character guidance separates current facts from evidence and relationships in drafts',()=>{
 const p=fixed({...base,kind:'character',entities:[{id:'a',kind:'character',name:'合成旅人'},{id:'b',kind:'character',name:'同行',unitIds:['u']}],entityTarget:{...base.entityTarget!,roleType:'SUPPORTING'}})
 assert.match(p,/evidence与facts同级/)
 assert.match(p,/characterId.*无法.*省略/)
 assert.match(p,/每个关系.*target.*description/)
 assert.doesNotMatch(p,/角色资料.*转义整个对象/)
})
test('656 chapter review requires present field names, correct references and exact complete changes',()=>{
 const p=fixed({...base,phase:'review',kind:undefined,intent:undefined,entityTarget:undefined,executionLane:'wizard-review-v1'})
 assert.match(p,/不加facts\./)
 assert.match(p,/引用.*同类型/)
 assert.match(p,/完全相同.*不报告/)
 assert.match(p,/完整字段值/)
})

test('656 per-target item and character field catalogues do not solicit unavailable links',()=>{
 const item=fixed(base)
 assert.doesNotMatch(item,/characterId|sceneId|itemId/)
 assert.match(item,/持有者.*地点.*text/)
 const scene={id:'s',kind:'scene',name:'合成场景',entityType:'PLACE'} as const
 const peer={id:'b',kind:'character',name:'合成同行者'} as const
 const hidden={...base,entities:[...base.entities!,scene,peer]}
 assert.deepEqual(JSON.parse(serializeImportAiPayload(hidden)).entities.map((e:{id:string})=>e.id),['a'])
 assert.doesNotMatch(fixed(hidden),/characterId|sceneId|itemId/)
 const visibleScene={...scene,unitIds:['u']},visiblePeer={...peer,unitIds:['u']}
 const withScene=fixed({...base,entities:[...base.entities!,visibleScene]})
 assert.match(withScene,/sceneId/);assert.doesNotMatch(withScene,/characterId|itemId/)
 const visible={...base,entities:[...base.entities!,visibleScene,visiblePeer]}
 assert.deepEqual(JSON.parse(serializeImportAiPayload(visible)).entities.map((e:{id:string})=>e.id),['a','s','b'])
 const both=fixed(visible)
 assert.match(both,/characterId/);assert.match(both,/sceneId/);assert.doesNotMatch(both,/itemId/)
 const role=fixed({...base,kind:'character',entities:[{...peer,id:'a'}],entityTarget:{id:'a',aliases:[],roleType:'SUPPORTING'}})
 const keys=role.match(/允许字段：(\{"character":\[.*?\]\})/)?.[1]
 assert.ok(keys);assert.doesNotMatch(keys,/characterId|itemId|sceneId/);assert.match(keys,/relationships/);assert.doesNotMatch(role,/characterId/)
})

test('656 merged role cannot invent character identifiers from unlinked drafts',()=>{
 const prompt=(facts:Record<string,string>)=>fixed({...base,kind:'character',entities:[{id:'a',kind:'character',name:'合成旅人'}],
  entityTarget:{id:'a',roleType:'SUPPORTING',aliases:[],depth:'major',drafts:[{segment:0,text:'合成草稿',facts}]}})
 assert.doesNotMatch(prompt({relationships:'[{"target":"同行者","description":"同路"}]'}),/characterId/)
 assert.match(prompt({relationships:'[{"target":"同行者","description":"同路","characterId":"b"}]'}),/characterId沿用/)
})
