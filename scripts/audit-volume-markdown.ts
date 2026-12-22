import {readFile} from 'node:fs/promises'
import {clearTimeout,setTimeout} from 'node:timers'
import {renderMarkdownBlocks} from '../src/lib/markdown'
import {DIAGRAM_KINDS,kindName} from '../src/components/editor/live/diagram-text'
import {chromium,type Browser} from 'playwright-core'
import {build} from 'esbuild'

type Metrics=Record<string,Record<string,number>>
type DiagramResult='rendered'|'failed'|'timedOut'|'unavailable'

/** Follow top-level fenced blocks, including ~~~ and code quoting a shorter fence. */
function openFence(text:string){
 let fence=''
 for(const line of text.split(/\r?\n/u)){
  const match=/^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line)
  if(!match)continue
  const [,mark,rest]=match
  if(!fence){if(mark[0]!=='`'||!rest.includes('`'))fence=mark}
  else if(mark[0]===fence[0]&&mark.length>=fence.length&&!rest.trim())fence=''
 }
 return !!fence
}

export function inspectField(text:string){
 const blocks=renderMarkdownBlocks(text)
 const html=blocks.flatMap(b=>b.kind==='html'?[b.html]:[]).join('')
 const diagrams=blocks.flatMap(b=>b.kind==='diagram'?[b.source]:[])
 const levels=new Set([...html.matchAll(/<h([1-6])(?: |[>])/g)].map(m=>m[1]))
 return {headings:levels.size>0,hierarchy:levels.size>1,strong:html.includes('<strong>'),italic:html.includes('<em>'),
  table:html.includes('<table>'),list:/<(ul|ol)(?: |>)/.test(html),unclosed:openFence(text),
  empty:!text.trim(),placeholder:/^\s*(?:待补充|待填写|暂无资料|TODO|以下是.*设定|作为.*模型)/mu.test(text),
  leakedMarkup:/<\/?(?:script|iframe|img|import-markdown|novel-import-data)\b/i.test(html),diagrams}
}

/** A renderer stuck in synchronous layout cannot run its own timer. Bound the wait in Node as well. */
export async function waitForAuditResult<T>(operation:Promise<T>,ms:number):Promise<T|undefined>{
 let timer:NodeJS.Timeout|undefined
 try{return await Promise.race([operation,new Promise<undefined>(resolve=>{timer=setTimeout(()=>resolve(undefined),ms)})])}
 finally{clearTimeout(timer)}
}

export async function auditDiagramResults(sources:string[]){
 const outcomes:DiagramResult[]=sources.map(()=>'unavailable')
 let browser:Browser|undefined
 try{
  const [script,css]=await Promise.all([
   build({entryPoints:['src/components/chat/chat-diagram.ts'],format:'iife',globalName:'Audit',write:false,bundle:true,platform:'browser',tsconfig:'tsconfig.json',logLevel:'silent'}),
   readFile('design/assets/web-tokens.css','utf8'),
  ])
  browser=await chromium.launch({headless:true,timeout:20000,executablePath:process.env.SHAKEINK_TEST_CHROMIUM??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
  const page=await browser.newPage({offline:true,serviceWorkers:'block'})
  page.setDefaultTimeout(20000)
  await page.route('**/*',route=>route.abort())
  await page.setContent('<html><body></body></html>')
  // Mermaid reads actual theme colors via computed styles. A bare document rejects valid diagrams.
  await page.addStyleTag({content:css})
  await page.addScriptTag({content:script.outputFiles[0].text})
  const deadline=Date.now()+120000
  for(const [index,source] of sources.entries()){
   if(Date.now()>=deadline)break
   if(!source.trim()){outcomes[index]='failed';continue}
   const outcome=await waitForAuditResult(page.evaluate(async source=>{
    const canvas=document.createElement('div')
    canvas.className='chat-diagram-canvas'
    document.body.appendChild(canvas)
    const paint=(window as unknown as {Audit:typeof import('../src/components/chat/chat-diagram')}).Audit.paintChatDiagram
    let cleanup:(()=>void)|undefined
    try{
     return await new Promise<DiagramResult>(done=>{
      cleanup=paint(canvas,source,{settled:true,onState(state){
       if(state==='drawing')return
       done(state==='svg'&&canvas.querySelector('svg')?'rendered':'failed')
      }})
     })
    }finally{cleanup?.();canvas.remove()}
   },source),Math.min(15000,deadline-Date.now()))
   outcomes[index]=outcome??'timedOut'
   // Mermaid uses a single queue. A wedged render also blocks later jobs.
   if(!outcome)break
  }
 }catch{
  // Keep browser, bridge and build diagnostics private. Unchecked sources remain explicitly unverified.
 }finally{if(browser)await waitForAuditResult(browser.close().catch(()=>{}),5000)}
 return outcomes
}

export async function inspectMarkdown(groups:Record<string,string[]>){
 const metrics:Metrics={}
 const diagrams=new Map<string,{group:string;kind:string}[]>()
 for(const [group,texts] of Object.entries(groups)){
  const m:Record<string,number>={total:texts.length,formatted:0,diagrams:0,rendered:0,failed:0,timedOut:0,unavailable:0,unique:new Set(texts).size}
  metrics[group]=m
  for(const text of texts){
   const {diagrams:graphs,...record}=inspectField(text)
   for(const [key,on] of Object.entries(record))m[key]=(m[key]??0)+Number(on)
   if(record.headings||record.table||record.strong||record.italic||record.list||graphs.length)m.formatted++
   for(const source of graphs){
    const name=kindName(source)
    const kind=DIAGRAM_KINDS.find(k=>k.name===name)?.key??'other'
    m.diagrams++;m[kind]=(m[kind]??0)+1
    if(!diagrams.has(source))diagrams.set(source,[])
    diagrams.get(source)!.push({group,kind})
   }
  }
 }
 if(diagrams.size){
  const results=await auditDiagramResults([...diagrams.keys()])
  let index=0
  for(const entries of diagrams.values()){
   const outcome=results[index++]
   for(const {group,kind} of entries){
    const m=metrics[group]
    m[outcome]++
    const key=kind+outcome[0].toUpperCase()+outcome.slice(1)
    m[key]=(m[key]??0)+1
   }
  }
 }
 return metrics
}

export function markdownSummary(metrics:Metrics){
 const sum=(field:string)=>Object.values(metrics).reduce((n,m)=>n+(m[field]??0),0)
 const total=sum('total'),formatted=sum('formatted'),diagrams=sum('diagrams'),rendered=sum('rendered')
 const failed=sum('failed'),timedOut=sum('timedOut'),unavailable=sum('unavailable'),unclosed=sum('unclosed'),leakedMarkup=sum('leakedMarkup')
 return {total,formatted,diagrams,rendered,failed,timedOut,unavailable,unclosed,leakedMarkup,
  ok:formatted>0&&diagrams===rendered&&!unclosed&&!leakedMarkup,
  coverage:{hierarchy:sum('hierarchy'),strong:sum('strong'),italic:sum('italic'),table:sum('table'),
   flowchart:sum('flowchartRendered'),block:sum('blockRendered'),mindmap:sum('mindmapRendered')}}
}
