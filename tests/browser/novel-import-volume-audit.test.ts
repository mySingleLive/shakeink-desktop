import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectMarkdown,markdownSummary} from '../../scripts/audit-volume-markdown'

test('651 offline chat renderer paints all three diagrams and isolates a bad or empty source',{timeout:90000},async()=>{
 const fence=(s:string)=>'```mermaid\n'+s+'\n```'
 const sources=['flowchart LR\nA[合成专用标记] --> B','block-beta\ncolumns 2\nx["左"] y["右"]','mindmap\n  root((测试))\n    示例', 'invalid graph syntax','']
 const metrics=await inspectMarkdown({settings:sources.map(fence),scene:[fence(sources[0])]})
 assert.equal(JSON.stringify(metrics).includes('合成专用标记'),false)
 const m=metrics.settings
 assert.deepEqual([m.diagrams,m.rendered,m.failed,m.timedOut],[5,3,2,0])
 assert.deepEqual([m.flowchartRendered,m.blockRendered,m.mindmapRendered],[1,1,1])
 const totals=markdownSummary(metrics)
 assert.deepEqual([totals.diagrams,totals.rendered,totals.failed],[6,4,2])
 assert.equal(totals.ok,false)
})

test('653 offline flowchart rendering accepts damaged labels, rejects ambiguous syntax and leaves other diagrams alone',{timeout:90000},async()=>{
 const fence=(s:string)=>'~~~mermaid\n'+s+'\n~~~'
 const lines=[
  '"入口" -->|"行走"| "平台"\n"平台" --> "入口"',
  'A "同名" -->|通过| B "同名"',
  'A["入口"] -->|"拾取"物品 "后退"| B["平台"]',
  'A["入口"] -->|行走"| B["平台"]',
  'A["入口"] --- B["\\"某人\\"居所"]',
  '"入口" -- "经过" --> "平台"',
  'A["入口"]) --> B["平台"]',
  'A["入口"] --> B["合法"]',
 ]
 const bad=['flowchart LR\n"单独" -- invalid syntax','flowchart LR\n%%{init: {}}%%\n"一" --> "二"','sequenceDiagram\n"一" --> "二"']
 const metrics=await inspectMarkdown({scene:lines.map(l=>fence('flowchart LR\n'+l)),other:bad.map(fence)})
 assert.equal(metrics.scene.rendered,lines.length)
 assert.equal(metrics.other.rendered,0)
})

test('653 repaired flowchart preserves distinct nodes, edge direction, visible labels and source', {timeout:60000},async()=>{
 const {chromium}=await import('playwright-core')
 const {build}=await import('esbuild')
 const {readFile}=await import('node:fs/promises')
 const code=await build({entryPoints:['src/components/chat/chat-diagram.ts'],format:'iife',globalName:'Graph',write:false,bundle:true,platform:'browser',tsconfig:'tsconfig.json',logLevel:'silent'})
 const browser=await chromium.launch({headless:true,executablePath:process.env.SHAKEINK_TEST_CHROMIUM??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 try{
  const page=await browser.newPage({offline:true,serviceWorkers:'block'})
  await page.route('**/*',r=>r.abort())
  await page.setContent('<div class="chat-diagram-canvas"></div>')
  await page.addStyleTag({content:await readFile('design/assets/web-tokens.css','utf8')})
  await page.addScriptTag({content:code.outputFiles[0].text})
  const original='flowchart LR\nA "同名" -->|途中"| B "同名"\nB -->|"位置"附近 "入口"|"出口"'
  const result=await page.evaluate(async source=>{
   const canvas=document.querySelector<HTMLElement>('.chat-diagram-canvas')!
   const graph=(window as unknown as {Graph:typeof import('../../src/components/chat/chat-diagram')}).Graph
   const state=await new Promise<string>(resolve=>graph.paintChatDiagram(canvas,source,{settled:true,onState(s){if(s!=='drawing')resolve(s)}}))
   const snapshot={state,nodes:Array.from(canvas.querySelectorAll('svg .node'),el=>el.textContent),
    links:Array.from(canvas.querySelectorAll('svg .flowchart-link'),el=>el.id),
    edges:Array.from(canvas.querySelectorAll('svg .edgeLabel'),el=>el.textContent),
    error:!!canvas.querySelector('.error-icon,.error-text'),source:(canvas as HTMLElement&{__chatDiagram:{source:string}}).__chatDiagram.source}
   const bad=source+'\nA "不同" --> C'
   return {...snapshot,rejected:await new Promise<string>(resolve=>graph.paintChatDiagram(canvas,bad,{settled:true,onState(s){if(s!=='drawing')resolve(s)}})),fallback:canvas.querySelector('pre')?.textContent===bad}
  },original)
  assert.equal(result.state,'svg');assert.equal(result.error,false);assert.equal(result.source,original)
  assert.deepEqual(result.nodes.sort(),['出口','同名','同名'].sort())
  assert.equal(result.links.length,2);assert.match(result.links[0],/A[-_]B/);assert.match(result.links[1],/B[-_]quoted1/)
  assert.ok(result.edges.includes('途中'));assert.ok(result.edges.includes('"位置"附近 "入口"'))
  assert.equal(result.rejected,'error');assert.equal(result.fallback,true)
 }finally{await browser.close()}
})
test('654 offline canvas paints unambiguous generated edges and refuses unknown wrappers',{timeout:90000},async()=>{
 const input=['flowchart LR\nA"起" --> B"终"','flowchart LR\nA["合成"] -->|"移动"|\nB["验证"]','textmate flowchart LR\nleft1["入口"] --> right1["出口"]','foreign flowchart LR\nA --> B']
 const metrics=await inspectMarkdown({scene:input.map(q=>'~~~mermaid\n'+q+'\n~~~')})
 assert.deepEqual([metrics.scene.flowchartRendered,metrics.scene.failed],[3,1])
})

test('655 offline renderer preserves names, arrows, chain nodes, sequence messages and source',{timeout:60000},async()=>{
 const {chromium}=await import('playwright-core')
 const {build}=await import('esbuild')
 const {readFile}=await import('node:fs/promises')
 const code=await build({entryPoints:['src/components/chat/chat-diagram.ts'],format:'iife',globalName:'Graph',write:false,bundle:true,platform:'browser',tsconfig:'tsconfig.json',logLevel:'silent'})
 const browser=await chromium.launch({headless:true,executablePath:process.env.SHAKEINK_TEST_CHROMIUM??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 try{
  const page=await browser.newPage({offline:true,serviceWorkers:'block'})
  await page.route('**/*',r=>r.abort())
  await page.setContent('<div class="chat-diagram-canvas"></div>')
  await page.addStyleTag({content:await readFile('design/assets/web-tokens.css','utf8')})
  await page.addScriptTag({content:code.outputFiles[0].text})
  const sources=[
   'flowchart LR\n甲·乙 -->|同伴、同事| 丙·丁\n丙·丁 --- 甲·乙\n甲·乙 ==> 乙\n乙 -.-> 丙·丁',
   'graph TB\n甲·乙[甲·乙] -->|"你好"| 丙[丙]',
   'flowchart LR\n  A["甲"] -->|"相识"] B["乙/丙"]\n  C --> D["丁"] --> E["戊"]\n  A -->|"认识"] E',
   'sequenceDiagram\n  参与者 甲\n  参与者 乙\n  participant 丙 as 丁\n  甲->>乙: 问好\n  乙-->>甲: 回答',
   'sequenceDiagram\n参与者 甲\n参与者 乙\n甲->>乙: 问好',
   'flowchart LR\n甲·乙 --> 丙\nclick 甲 "evil"',
   'sequenceDiagram\n参与者 甲\n甲->>乙: <script>bad</script>',
   'flowchart LR\n甲-->|同事|乙·丙','flowchart LR\n甲·乙 -- 同伴、同事 --> 丙',
   'flowchart LR\nA["甲"] -->|"流程"| B["乙"}','flowchart LR\nA --> B["乙"}<|--',
  ]
  const results=await page.evaluate(async sources=>{
   const canvas=document.querySelector<HTMLElement>('.chat-diagram-canvas')!
   const graph=(window as unknown as {Graph:typeof import('../../src/components/chat/chat-diagram')}).Graph
   const results=[]
   for(const source of sources){
    const state=await new Promise<string>(resolve=>graph.paintChatDiagram(canvas,source,{settled:true,onState(s){if(s!=='drawing')resolve(s)}}))
    const [nodes,edges,messages,actors]=['.node','.edgeLabel','.messageText','text.actor'].map(selector=>Array.from(canvas.querySelectorAll('svg '+selector),n=>n.textContent))
    results.push({state,nodes,edges,messages,actors,links:Array.from(canvas.querySelectorAll('svg .flowchart-link'),n=>n.id),
     original:(canvas as HTMLElement&{__chatDiagram:{source:string}}).__chatDiagram.source,raw:canvas.querySelector('pre')?.textContent})
   }
   return results
  },sources)
  assert.deepEqual(results.map(v=>v.original),sources)
  assert.deepEqual(results.map(v=>v.state),['svg','svg','svg','svg','svg','error','error','svg','svg','svg','error'])
  assert.deepEqual(results[0].nodes.sort(),['甲·乙','丙·丁','乙'].sort())
  assert.ok(results[0].edges.includes('同伴、同事'));assert.equal(results[0].links.length,4)
  assert.match(results[0].links[0],/person1[-_]person2/);assert.match(results[0].links[1],/person2[-_]person1/)
  assert.deepEqual(results[1].nodes.sort(),['甲·乙','丙'].sort());assert.ok(results[1].edges.includes('你好'))
  assert.equal(results[2].nodes.length,5);assert.equal(results[2].links.length,4)
  assert.ok(results[2].nodes.includes('乙/丙'));assert.ok(results[2].edges.includes('相识'))
  assert.deepEqual(results[3].messages,['问好','回答']);assert.ok(results[3].actors.includes('丁'))
  assert.deepEqual(results[7].nodes.sort(),['乙·丙','甲'].sort())
  assert.deepEqual(results[8].nodes.sort(),['甲·乙','丙'].sort())
  assert.ok(results[7].edges.includes('同事'))
  assert.ok(results[8].edges.includes('同伴、同事'))
  for(const i of [7,8])assert.match(results[i].links[0],/person1[-_]person2/)
  assert.match(results[9].links[0],/A[-_]B/);assert.ok(results[9].edges.includes('流程'))
  for(const i of [5,6,10])assert.equal(results[i].raw,sources[i])
 }finally{await browser.close()}
})

test('656 offline diagrams preserve compact edges and leave ambiguous directions as source',{timeout:90000},async()=>{
 const graphs=['甲-->|同事|乙·丙','甲·乙 -- 同伴、同事 --> 丙','A["甲"] -->|"流程"| B["乙"}','A --> B["乙"}<|--']
 const {character:m}=await inspectMarkdown({character:graphs.map(g=>'~~~mermaid\nflowchart LR\n'+g+'\n~~~')})
 assert.deepEqual([m.rendered,m.failed],[3,1])
})
