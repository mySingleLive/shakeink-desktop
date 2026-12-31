import assert from 'node:assert/strict'
import {test} from 'node:test'
import {tocEdition} from '../../desktop/core/novel-import-toc-edition'

const name='Gardens of Glass',author='E. Rose'
const declaration='The Project Gutenberg eBook of '+name+', by '+author
const opening='*** START OF THIS PROJECT GUTENBERG EBOOK '+name.toUpperCase()+' ***'
const closing=opening.replace('START','END')
const copyright='THE FULL PROJECT GUTENBERG LICENSE'
const release=[
 declaration,'',
 'This eBook is for the use of anyone anywhere at no cost and with',
 'almost no restrictions whatsoever. See the Project Gutenberg License',
 'included with this eBook or online at www.gutenberg.org.','',
 'Title: '+name,'Author: '+author,'Release Date: March 1, 2020 [EBook #123]','Language: English','',
 opening,'',name,'','A Tale in Winter','','by '+author,'','CONTENTS','',
]
const tail=['End of '+declaration,'',closing,'',copyright,'',
 'Please read this before you distribute or use this work.','',
 'Visit www.gutenberg.org for information about new eBooks.','']
const story='The air was cold. A gardener hurried past the gate, carrying a glass lantern. 🌱'
const headings=['I A New Path','II The Pool','III A New Path']
function sample(eol:string,prologue:boolean,epilogue:boolean){
 const titles=[...(prologue?['Prologue']:[]),...headings,...(epilogue?['Epilogue']:[])]
 const head=[...release,...titles.map(t=>' '+t),'','',''].join(eol)
 const chapters=titles.map(t=>{
  const heading=t.replace(/^([IVX]+) /u,'$1'+eol.repeat(3)+' ')
  return [' '+heading,'',story,'',story,'','',''].join(eol)
 })
 const text=head+chapters.join('')+tail.join(eol)
 return {titles,head,chapters,text}
}

for(const [eol,prologue,epilogue] of [['\r\n',false,true],['\n',true,true],['\r',true,false]] as const){
 test('705-E02 发行声明、目录、分行标题与原始 UTF-16 范围 '+JSON.stringify(eol),()=>{
  const {text,head,chapters,titles}=sample(eol,prologue,epilogue)
  const layout=tocEdition(text)
  assert.ok(layout)
  assert.equal(layout.start,head.length)
  assert.equal(layout.end,head.length+chapters.join('').length)
  assert.equal(text.slice(layout.start,layout.end),chapters.join(''))
  assert.deepEqual(layout.cuts,titles.map((title,i)=>({title,start:chapters.slice(0,i).join('').length})))
  for(const [i,c] of layout.cuts.entries()){
   const next:{start:number}|undefined=layout.cuts[i+1]
   assert.equal(text.slice(layout.start+c.start,next?layout.start+next.start:layout.end),chapters[i])
  }
 })
}

test('705-E02 可核对的短发行声明、另一组书名和作者、独立尾声与不同章节数',()=>{
 const title='A Ferry at Dusk'
 const marker='*** START OF THE PROJECT GUTENBERG EBOOK '+title+' ***'
 const intro=[marker,'',title,'By J. Lane','','Table of Contents','','I North','II South','Epilogue','',''].join('\n')
 const chapter1='I\nNorth\n\n'+story+'\n\n',chapter2='II\nSouth\n\n'+story+'\n\n'
 const body=chapter1+chapter2+'Epilogue\n\n'+story+'\n'
 const result=tocEdition(intro+body+marker.replace('START','END'))
 assert.deepEqual(result,{start:intro.length,end:intro.length+body.length,cuts:[
  {start:0,title:'I North'},{start:chapter1.length,title:'II South'},{start:chapter1.length+chapter2.length,title:'Epilogue'},
 ]})
})

test('705-E02 普通代词、引述声明、标题前叙事和不完整发行信息均不触发自动删除',()=>{
 const {text,head,chapters}=sample('\n',false,true)
 const before=text.slice(0,text.indexOf('CONTENTS'))
 const body=chapters.join('')
 const after=text.slice(head.length+body.length)
 const invalid=[
  body,
  before+body+after,
  story+'\n'+text,
  text.replace(opening,''),
  text.replace(closing,''),
  text.replace(closing,closing.replace(name.toUpperCase(),'ANOTHER WORK')),
  text.replace('Author: '+author,'Author: A. Different'),
  text.replace(name+'\n\nA Tale', 'Another Story\n\nA Tale'),
  text.replace('A Tale in Winter','The ship returned. Nobody answered the bell.'),
  text.replace('CONTENTS',story+'\n\nCONTENTS'),
  text.replace('CONTENTS','CONTENTS\n\n'+story),
  head+story+'\n\n'+body+after,
  head+'I\n\n'+story+'\n\n'+body+after,
  head+body.replace(story,story+'\n\n'+closing)+after,
  head+body.replace(story,story+'\n\n'+opening)+after,
  text.replace(copyright,'A different notice'),
  text.replace('End of '+declaration,'End of '+declaration.replace(name,'A Different Title')),
  text+story,
 ]
 invalid.forEach((value,i)=>assert.equal(tocEdition(value),undefined,'反例 '+i))
})

test('705-E02 对目录逐项检查，拒绝缺章、乱序、不规范罗马编号或副标题不符',()=>{
 const {text,head,chapters}=sample('\n',false,true)
 const body=chapters.join(''),after=text.slice(head.length+body.length)
 const invalid=[
  head+body.replace('The Pool','A Different Pool')+after,
  head+body.replace('The Pool\n','')+after,
  head+body.replace(chapters[1],'')+after,
  head+body.replace(' II\n',' IV\n')+after,
  head+body.replace(' Epilogue\n','')+after,
  text.replace(' II The Pool\n',''),
  text.replaceAll(' II ',' I ').replaceAll(' II\n',' I\n'),
  text.replaceAll(' III ',' IIII ').replaceAll(' III\n',' IIII\n'),
  text.replaceAll(' I ',' II ').replaceAll(' I\n',' II\n'),
  text.replace(' I A New Path',' I. A New Path'),
  head+body.replace(chapters[1],chapters[1]+chapters[1])+after,
  head+body.replace(chapters[1],' II\n\n The Pool\n\n')+after,
  head+body.replace(' I\n',' I am a traveler\n')+after,
 ]
 invalid.forEach((value,i)=>assert.equal(tocEdition(value),undefined,'反例 '+i))
})

test('705-E02 声明中的授权段落可以换行，残缺许可或夹入独立叙事拒绝自动裁切',()=>{
 const {text,chapters}=sample('\n',false,true)
 const reflow=text.replace('anyone anywhere at no cost and with\nalmost','anyone anywhere at\nno cost and with almost')
 const layout=tocEdition(reflow)
 assert.ok(layout)
 assert.equal(reflow.slice(layout.start,layout.end),chapters.join(''))
 for(const value of [
  text.replace(declaration,name+', by '+author),
  text.replace(/Please read this[\s\S]*$/u,story+'\n\nSubscribe to our newsletter.'),
  text.replace('almost no restrictions',story+'\n\nalmost no restrictions'),
  text.replace('by '+author+'\n\nCONTENTS','by '+author+'\n\nPrologue\n\n'+story+'\n\nCONTENTS'),
  text.replace(copyright,'***** This file has a name *****\n\n'+story+'\n\nSTART: FULL LICENSE\n\n'+copyright),
  text.replace('Visit www.gutenberg.org for information about new eBooks.',''),
 ])assert.equal(tocEdition(value),undefined)
})
