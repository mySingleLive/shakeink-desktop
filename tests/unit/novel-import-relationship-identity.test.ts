import assert from 'node:assert/strict'
import {test} from 'node:test'
import {filterImportRelationships, type RelationPerson} from '../../desktop/core/novel-import-relationship-identity'
import type {ImportRelationship} from '../../desktop/core/novel-import-semantics'

const owner:RelationPerson={id:'a',name:'艾·林',aliases:['Ａｌｉｎ','青灯','巡夜人']}
const peer:RelationPerson={id:'b',name:'何生',aliases:['何先生','巡夜人']}
const roster=[owner,peer]
const row=(target:string,characterId?:string):ImportRelationship=>({
 target,description:'同在渡口当值。',relation:'同僚',...(characterId?{characterId}:{})
})

test('691: reject the owner by full normalized spelling or unique alias, never by substring',()=>{
 const keep=[row('艾·林的哥哥'),row('青灯客'),row('林'),row('艾-林'),row('ALINE')]
 const self=['艾·林',' 艾　• 林 ','艾・林','艾･林','艾‧林','艾林','aLiN','Ａ Ｌ Ｉ Ｎ','青 灯']
 assert.deepEqual(filterImportRelationships(owner,roster,[...self.map(n=>row(n)),...keep]),keep)
 assert.deepEqual(filterImportRelationships(owner,[peer],[row('青灯'),row('艾·林'),row('未知','a')]),[])
})

test('691: same name needs a distinct matching ID, ambiguous aliases remain unbound',()=>{
 const twin:RelationPerson={id:'c',name:'艾·林'}
 const keep=[row('艾•林','c'),row('巡夜人'),row('巡夜人','b')]
 assert.deepEqual(filterImportRelationships(owner,[...roster,twin],[
  row('艾·林'),row('艾·林','a'),row('艾·林','unknown'),...keep,
 ]),keep)
 const aliasOwner={...owner,aliases:['何生']}
 assert.deepEqual(filterImportRelationships(aliasOwner,[aliasOwner,peer],[row('何生'),row('何生','b')]),[row('何生'),row('何生','b')])
})

test('691: correct an explicit self ID only for one exact other identity, reject contradictory owner targets',()=>{
 const second:RelationPerson={id:'c',name:'陆生',aliases:['老友']}
 const people=[owner,{...peer,aliases:[...peer.aliases!,'老友']},second]
 assert.deepEqual(filterImportRelationships(owner,people,[
  row('何生','a'),row(' 何 先生 ','a'),row('老友','a'),row('巡夜人','a'),row('何生之兄','a'),
  row('艾·林','b'),row('青灯','b'),row('艾林','a'),row('未知','a'),
 ]),[row('何生','b'),row(' 何 先生 ','b')])
})

test('691: preserve order, unlabelled rows, duplicates, free references and original input',()=>{
 const empty={...row('何生'),relation:''}
 const legacy={target:'何先生',description:'**师父**　授业五年。'}
 const rows=[empty,row('青灯'),legacy,row('何生','a'),empty,row('未入册'),row('何生','unknown')]
 const original=structuredClone(rows)
 assert.deepEqual(filterImportRelationships(owner,roster,rows),[empty,legacy,row('何生','b'),empty,row('未入册'),row('何生','unknown')])
 assert.deepEqual(rows,original)
 assert.deepEqual(filterImportRelationships(owner,roster,[]),[])
})
