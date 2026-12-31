import assert from 'node:assert/strict'
import test from 'node:test'
import {chapterHeading} from '../../src/lib/chapter-reader'
import {collectionDocument} from '../../src/lib/collection-export'
import {readManuscriptPaths} from '../../desktop/service/manuscript-paths'

const outer={title:'第一部 启程',start:0}
const chapter={id:'c',index:1,title:'第一目 破晓',text:'客船驶入港口。'}
const book={novelId:'n',title:'旅途',author:'合成',synopsis:'',coverUrl:null,kind:'content' as const}
const volume={id:'v',title:'旧城',summary:'',index:1,parents:[outer,{title:'第一篇 旧城',start:10}],chapters:[chapter]}

test('707 编辑和阅读的标题区遵循原书层级，保留无编号的标题',()=>{
 const ungrouped={...volume,parents:[]}
 const plain=chapterHeading({index:1,title:'未分章正文',volume:ungrouped})
 assert.deepEqual([plain.volumeLabel,plain.crumbVolume,plain.numberLabel,plain.titleLabel],['','','','正文'])
 const star=chapterHeading({index:1,title:'☆、1 归航',volume:ungrouped})
 assert.equal(star.crumbChapter,'☆、1 归航')
 const leaf=chapterHeading({...chapter,volume})
 assert.deepEqual([leaf.crumbVolume,leaf.numberLabel,leaf.titleLabel],['第一部 启程 › 第一篇 旧城','第一目','破晓'])
})
test('707 导出的标题树不重复父项，也不补卷或给未分章正文补标题',()=>{
 const second={...volume,id:'v2',index:2,parents:[outer,{title:'第二篇 港口',start:120}],chapters:[{...chapter,id:'c2',title:'第二目 归家'}]}
 const doc=collectionDocument({...book,volumes:[volume,second]})
 assert.deepEqual(doc.blocks.filter(b=>b.heading).map(b=>[b.heading,b.runs[0].text]),[[1,'第一部 启程'],[2,'第一篇 旧城'],[3,'第一目 破晓'],[2,'第二篇 港口'],[3,'第二目 归家']])
 const plain=collectionDocument({...book,volumes:[{...volume,parents:[],chapters:[{...chapter,title:'未分章正文'}]}]})
 assert.deepEqual(plain.blocks.map(b=>b.runs[0].text),[chapter.text])
 const single=collectionDocument({...book,volumes:[{...volume,parents:[]}]})
 assert.match(single.markdown,/^## 第一目 破晓$/m)
 assert.doesNotMatch(single.markdown,/卷|章/)
})
test('707 损坏、跨作品、重复、倒置的导入快照均不能隐藏手工卷',()=>{
 const row={id:'v',index:1,title:'旧城',parents:volume.parents}
 const valid={novelId:'n',volumes:[row]}
 assert.deepEqual(readManuscriptPaths('n',valid)?.get('v'),row)
 const conflict={...row,id:'v2',index:2,parents:[{title:'第二部',start:0},{title:'第一篇',start:30}]}
 for(const bad of [null,{},{...valid,volumes:[row,conflict]}, {...valid,novelId:'x'}, {...valid,volumes:[row,row]}, {...valid,volumes:[{...row,parents:[...row.parents].reverse()}]}, {...valid,volumes:[{...row,index:2}]}, {...valid,volumes:[{...row,parents:[outer,outer,outer]}]}]){
  assert.equal(readManuscriptPaths('n',bad),undefined)
 }
})
