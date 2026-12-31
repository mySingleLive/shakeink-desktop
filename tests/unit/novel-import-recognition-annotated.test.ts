import assert from 'node:assert/strict'
import {test} from 'node:test'
import {annotatedEdition} from '../../desktop/core/novel-import-annotated-edition'

// Synthetic transcriptions only. All coordinates below are native JS offsets.
const ticks='```'
const front=[ticks,'山窗①','','作者：李澄','']
const date='　　　　二〇一七年九月八日。'
const chapterBody=['　　第一章　檐下','','　　风吹进院子。🌧️落在廊下②。','','　　第二章 归路','','　　檐下，雨声渐远③。','',date,'','']
const notes=['□注释','','①本篇最初刊载于春日选本。','','②廊下：院落中的小路。','','③雨声：另本作风声。','',ticks]
const fixture=(before=front,body=chapterBody,after=notes,nl='\n')=>[...before,...body,...after].join(nl)+nl

test('E01a 中文章名按围栏内原始字符定位，全部缩进、空行、落款和注号保持不变',()=>{
 for(const nl of ['\n','\r\n']){
  const input=fixture(front,chapterBody,notes,nl),expected=chapterBody.join(nl)+nl
  const layout=annotatedEdition(input)
  assert.ok(layout)
  assert.equal(input.slice(layout.start,layout.end),expected)
  assert.ok(!layout.generatedOpening)
  assert.equal(layout.colophon,expected.indexOf(date))
  assert.deepEqual(layout.cuts,[{start:0,title:'第一章　檐下'},{start:expected.indexOf('　　第二章'),title:'第二章 归路'}])
 }
})

test('E01b 连续汉字小节和无题叙事序文，保留题前对白和夹在正文里的引用',()=>{
 const pre=['~~~text','青瓦⑴','']
 const body=['　　“看那边。”','　　云走得很慢⑵。','','　　一','','　　午时到了。','','　　二','','> 旧信里的话。','','　　三','','　　晚风停了⑶。','','一九八三年十月','。','']
 const tail=['注释','','⑴本文原载于地方报刊。','','⑵云：低云。','','⑶风：山风。','~~~']
 const input=fixture(pre,body,tail),expected=body.join('\n')+'\n'
 const layout=annotatedEdition(input)
 assert.ok(layout)
 assert.equal(layout.generatedOpening,true)
 assert.equal(input.slice(layout.start,layout.end),expected)
 assert.equal(layout.colophon,expected.indexOf('一九八三年十月'))
 assert.deepEqual(layout.cuts,[{start:0,title:'正文序言'},...['一','二','三'].map(title=>({start:expected.indexOf('　　'+title+'\n'),title}))])
})

test('E01c 同轴题名和署名的未分章短篇仅使用无注号书名，保留独立尾注号',()=>{
 const pre=[ticks,'          回航记⑴','','           方青','']
 const body=['　　小舟⑵靠岸了。','','　　灯还亮着。','','　　　　　　　　一九八五年七月。','⑶','','']
 const tail=['注释','','⑴本文最初发表于旧月刊。','','⑵舟：木船。','','⑶另本署有具体日期。',ticks]
 const input=fixture(pre,body,tail),expected=body.join('\n')+'\n'
 const layout=annotatedEdition(input)
 assert.ok(layout)
 assert.equal(layout.generatedOpening,true)
 assert.equal(input.slice(layout.start,layout.end),expected)
 assert.equal(layout.colophon,expected.indexOf('　　　　　　　　'))
 assert.deepEqual(layout.cuts,[{start:0,title:'回航记'}])
})

test('E01d 出版说明可以作为未写在标题后的首注，不同编号族依次重排且按实符对照',()=>{
 const pre=[ticks,'晓霜','']
 const body=['第一章 过桥','','他往桥上走⑵。','夜里①有人来。','','第二章　观潮','','船开了㊀，云散了（⒈）。','',date,'']
 const tail=['□注释','','⑴本篇最初发表在年选中。','','⑵桥名。','','①旧本作清晨。','','㊀潮汐。','','（⒈）一作雪。',ticks]
 const input=fixture(pre,body,tail),layout=annotatedEdition(input)
 assert.ok(layout)
 assert.equal(input.slice(layout.start,layout.end),body.join('\n')+'\n')
 assert.equal(layout.cuts.length,2)
})

test('E01e 保护缺失或额外围栏、普通代码、疑似署名与未能一一对应的注释',()=>{
 const ok=fixture()
 for(const input of [
  ok.slice(3),ok.slice(0,-4),ok.replace(ticks,'```js'),ok.replace(ticks,'~~~~'),
  ok.replace('院子。','院子。\n```\nalert(1)\n```\n'),ok+'附记：另一段故事。\n',
  ok.replace('山窗①','“风停了吗？”①'),ok.replace('作者：李澄','作者：他走到了门外。'),
  ok.replace('□注释','正文'),ok.replace('廊下②','廊下'),ok.replace('③雨声','④雨声'),
  ok.replace('③雨声','②雨声'),ok.replace('①本篇','①②本篇'),
  ok.replace('风声。','风声。\n\n推开门，屋里有人。'),ok.replace('风声。','风声。\n屋里有人。'),
  ok.replace('风声。','风声。\n\n第三章 后来\n风又起了。'),
  ok.replace('第二章','第三章'),ok.replace('第二章','第一章'),ok.replace('第二章','第二卷'),
  fixture([ticks,'风①','','作者：江蓝',''],['const a = 1; // ②','const b = 2; // ③',''],notes),
 ])assert.equal(annotatedEdition(input),undefined)
})

test('E01f 不把首句短对白或没有可靠依据的短人名当成署名删去',()=>{
 for(const opening of ['　　“阿岚！”','　　阿岚']){
  const lines=[opening,'',...chapterBody]
  const input=fixture([ticks,'山窗①',''],lines)
  const layout=annotatedEdition(input)
  if(layout)assert.equal(input.slice(layout.start,layout.end),lines.join('\n')+'\n')
 }
})

test('E01g 未核实的卷名、混用的章节格式、遗漏的汉字节号均让整书退回常规识别',()=>{
 for(const line of ['上卷 北岸','卷一：归路','第一卷海上','第三部：秋日','第三章夜色','第 3 章 旧街','番外一','尾声','Chapter III','四']){
  assert.equal(annotatedEdition(fixture().replace('　　第二章 归路',line+'\n\n　　第二章 归路')),undefined,line)
 }
 for(const sequence of [['一','三'],['一','一'],['二','三']]){
  const body=[sequence[0],'','水边②。','',sequence[1],'','飞鸟③。','',date,'']
  assert.equal(annotatedEdition(fixture(front,body)),undefined)
 }
})

test('E01h 只标识独立有效日期，日历、注号和落款起点都须明确',()=>{
 for(const stamp of ['二〇一七年十三月','2022年2月29日。','2010年11月31日','2010年0月','二〇一七年十月在河畔','十月初三','并非落款。\n2010年8月','2010年8月\n随后，天晴了。']){
  const input=fixture().replace(date,stamp)
  assert.equal(annotatedEdition(input)?.colophon,undefined,stamp)
 }
 const leap=fixture().replace(date,'　　２０２４年２月２９日。')
 const layout=annotatedEdition(leap)
 assert.ok(layout)
 assert.equal(layout.start+layout.colophon!,leap.indexOf('　　２０２４'))
})

test('E01i 书名位置若可能是紧排章节或序文标题，保留原范围',()=>{
 for(const heading of ['第一章归来','序言','尾声','第二卷冬日','第一回山窗']){
  assert.equal(annotatedEdition(fixture().replace('山窗①',heading+'①')),undefined)
 }
})

test('E01j 同轴短章名不可识别成署名',()=>{
 for(const label of ['序章','楔子','尾声','番外','前言','引子','后记','下卷','序言','十一']){
  const input=fixture([ticks,'        山①','','        '+label,''])
  const layout=annotatedEdition(input)
  if(layout)assert.ok(layout.start<=input.indexOf(label),label)
 }
})

test('E01k 尾声或新章节夹在注释编号、等宽续行中时，不能整段排除',()=>{
 const prefix=[ticks,'水流①','']
 for(const final of ['尾声','第二章 归来','引子','下卷']){
  const wrapped=['注释','','①本篇最初刊载于春日选本第一册。','注释续文。','②旧版插画，绘于夏季炎热的午后。',final,ticks]
  assert.equal(annotatedEdition(fixture(prefix,['　　河水②漫过了堤岸。',''],wrapped)),undefined)
  assert.equal(annotatedEdition(fixture().replace('③雨声：另本作风声。','③'+final+' 我们又相逢了。')),undefined)
 }
})
