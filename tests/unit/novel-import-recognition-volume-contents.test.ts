import assert from 'node:assert/strict'
import {test} from 'node:test'
import {tocEdition} from '../../desktop/core/novel-import-toc-edition'

const name='Window Gardens',author='A. H. Green'
const open='*** START OF THE PROJECT GUTENBERG EBOOK '+name.toUpperCase()+' ***'
const close=open.replace('START','END')
const story='A lamp shone in the glasshouse. 🌱 The seedlings had grown in the night.'
function source(newline:string,volumes:string[],chapters:string[][],stamp='',split=false){
 const toc=volumes.flatMap((v,i)=>[v+'.',...chapters[i].map(c=>c.includes('. ')?c.replace('. ','    '):c+'.')])
 const front=[open,'',name,'by '+author,'','Table of Contents','',...toc,'',''].join(newline)
 let body=''
 const cuts=[]
 for(const [i,volume] of volumes.entries())for(const [j,title] of chapters[i].entries()){
  const start=body.length
  if(!j)body+='  '+volume+newline.repeat(3)
  body+=' '+(split?title.replace('. ','.'+newline+'   '):title)
  cuts.push({start,volume,title,headingEnd:body.length})
  body+='  '+newline.repeat(2)+story+newline.repeat(3)
 }
 const terminator=body.length
 if(stamp)body+=' '+stamp+newline.repeat(2)
 const text=front+body+close+newline
 const layout={start:front.length,end:front.length+body.length,cuts,...(stamp?{terminator}:{})}
 return {text,front,body,layout}
}
const named=['Book the First--Dawn','Book the Second--Evening']
const numbered=[['CHAPTER I. A Road','CHAPTER II. A Ferry'],['CHAPTER I. A Road','CHAPTER II. A Garden','CHAPTER III. A Gate']]

test('MV2 named books, repeated ordinals and subtitles, original line offsets and title punctuation',()=>{
 for(const newline of ['\n','\r\n','\r'])for(const split of [true,false]){
  const {text,layout,body}=source(newline,named,numbered,'',split)
  const found=tocEdition(text)
  assert.deepEqual(found,layout)
  assert.equal(text.slice(found.start,found.end),body)
  for(const c of layout.cuts)assert.equal(body.slice(c.headingEnd).trimStart().startsWith(story),true)
 }
})

test('MV2 Roman or decimal ordinals restart per volume, plain headings keep the first story line',()=>{
 for(const stamp of ['FINIS','THE END',''])for(const style of ['Volume','Part']){
  const digits=style==='Volume'?['I','II','III','IV']:['1','2','3','4']
  const volumes=digits.map(d=>style+' '+d)
  const chapters=volumes.map((_,i)=>digits.slice(0,i+1).map(d=>'Chapter '+d))
  const {text,layout}=source('\r\n',volumes,chapters,stamp)
  assert.deepEqual(tocEdition(text),layout)
  assert.deepEqual(tocEdition(text.replace(story,'Chapter I\n\n'+story)),undefined)
 }
})

test('MV2 verify current release credits, full terms and archive notice without requiring obsolete filenames',()=>{
 const header=['The Project Gutenberg eBook of '+name,'',
  'This eBook is for the use of anyone under the Project Gutenberg License at www.gutenberg.org.',
  '','Title: '+name,'Author: '+author,'','   ','  ','Release Date: May 2, 2010 [eBook #12345]',
  '    Most recently updated: July 11, 2020','Other information and formats: www.gutenberg.org/ebooks/12345','Language: English','',''].join('\n')
 const footer=['','Updated editions will replace the previous one.','',
  'Project Gutenberg works should be used in accordance with the license.','',
  'START: FULL LICENSE','','THE FULL PROJECT GUTENBERG™ LICENSE','',
  'Please read this before you distribute or use this work.','Visit www.gutenberg.org to receive the newsletter.'].join('\n')
 const {text,layout}=source('\n',named,numbered,'',true)
 const raw=header+text+footer
 assert.deepEqual(tocEdition(raw),{...layout,start:layout.start+header.length,end:layout.end+header.length})
 for(const altered of [
  raw.replace('Other information and formats:','My account of the voyage:'),
  raw.replace('Updated editions',story+'\n\nUpdated editions'),
  raw.replace('Project Gutenberg works',story+'\n\nProject Gutenberg works'),
  raw.replace('THE FULL PROJECT GUTENBERG™ LICENSE','NOTICE'),
  raw.replace('START: FULL LICENSE',story),
 ])assert.equal(tocEdition(altered),undefined)
})

test('MV2 no inferred cut on mismatched books, uncovered framing, interrupted or false headers',()=>{
 const {text,front,body}=source('\n',named,numbered,'FINIS',true)
 const change=(before:string,after:string)=>front+body.replace(before,after)+close
 const invalid=[
  ...['Epilogue','Appendix','The Prologue'].map(section=>text.replace('by '+author,section+'\nby '+author)),
  text.replace(open,''),text.replace(close,''),text.replace('Table of Contents','Index'),
  text.replace('by '+author,'Preface\nby '+author),text.replace('by '+author,'The Preface\nby '+author),front+'Foreword\n'+story+'\n'+body+close,
  front+'Opening words.\n'+body+close,change(named[0],named[0]+'\nPrologue\n'+story),
  change(named[1],''),change(named[1],named[0]),change(named[1],named[1]+'!'),
  text.replaceAll('Evening','Dawn'),text.replaceAll('Second--','Fourth--'),
  change('A Ferry','Another Ferry'),change('A Garden',''),change('CHAPTER I.','CHAPTER IV.'),
  change('CHAPTER II.','CHAPTER I.'),change('CHAPTER II.','“CHAPTER II.”'),
  text.replaceAll('CHAPTER III','CHAPTER IIII'),text.replace('CHAPTER III    A Gate',''),
  change(story,''),change(story,'!'),change(story,story+'\n\nCHAPTER IX.\nUnexpected\n'+story),
  change(story,story+'\n\n“CHAPTER IV.”\n'+story),change(story,story+'\n\nEpilogue\n'+story),
  change(story,story+'\n\nAfterword\n'+story),change(story,story+'\n\nPREFACE: A New Beginning\n'+story),
  change(story,story+'\n\nBook the Third--Night\n'+story),
  change('FINIS','FINIS\n\n'+story),change(story,close+'\n'+story),
 ]
 invalid.forEach((raw,i)=>assert.equal(tocEdition(raw),undefined,'negative case '+i))
})

test('MV2 repeated number-only chapter names remain distinct under English book numbers',()=>{
 const books=['Book One','Book Two']
 const chapters=[['Chapter 1','Chapter 2'],['Chapter 1','Chapter 2']]
 const {text,layout}=source('\n',books,chapters)
 assert.deepEqual(tocEdition(text),layout)
 assert.equal(tocEdition(text.replaceAll('Book Two','Book Three')),undefined)
 assert.equal(tocEdition(text.replaceAll('Book Two','Book One')),undefined)
})

test('MV2 a printed volume ending alone cannot establish chapter content',()=>{
 const {front,body}=source('\n',['Part 1','Part 2'],[['Chapter 1'],['Chapter 1']])
 assert.equal(tocEdition(front+body.replace(story,'End of the first part.')+close),undefined)
})
