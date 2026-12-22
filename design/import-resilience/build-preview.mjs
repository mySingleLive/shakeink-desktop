/* Offline review build. No application entry point, file access bridge or model. */
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {dirname,resolve} from 'node:path'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import * as lucide from 'lucide-react'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {marked} from 'marked'

const dir=dirname(fileURLToPath(import.meta.url)), root=resolve(dir,'../..')
const read=f=>readFile(resolve(dir,f),'utf8')
const theme=await read('../../src/app/globals.css')
const tokens=['paper','ink'].map(t=>theme.match(new RegExp('\\.'+t+' \\{[^}]+\\}'))[0]).join('\n')
const icons={}
for(const token of 'BookOpen BookMarked BookOpenText LibraryBig Check ChevronRight ChevronLeft ChevronDown ChevronUp ChevronsUpDown X Minus Plus Settings2 ArrowLeft ArrowRight ArrowUpRight CornerUpLeft RotateCcw RefreshCw TriangleAlert CircleAlert ShieldCheck CircleCheck CircleCheckBig CircleX CircleHelp CircleDashed Info Clock3 Timer MapPin Landmark Building2 House Trees Mountain Waves DoorOpen Route Castle Store Users UserRound UserRoundCheck Sparkles Gem Package Globe Globe2 ListTree ListChecks Network ScrollText FileText Files FolderOpen Folder Input FileUp FileCheck2 FileQuestion FileWarning FileSearch BookCopy ClipboardList Copy Layers3 Image Images Search Eye EyeOff CodeXml CircleStop Pause Play SkipForward FastForward Ellipsis MoreHorizontal Sun Moon PanelLeft ListFilter SlidersHorizontal Pencil PenLine GitMerge Workflow Waypoints Milestone Drama NotebookPen Feather Compass LockKeyhole Unlink Link2Off Link2 OctagonAlert ChevronFirst Undo2 CircleMinus CloudOff LoaderCircle WifiOff BadgeCheck MoveRight SquareArrowOutUpRight CheckCheck FilePenLine ChartNoAxesColumn TreePine Anchor Ship ShipWheel Flag Droplets Tent Telescope Map Home Hourglass'.split(' ')){
 if(lucide[token])icons[token]=renderToStaticMarkup(React.createElement(lucide[token],{size:16,strokeWidth:1.8,'aria-hidden':true}))
}
const docs=[
 ['潮汐与通航','流程图',`## 雾海通航法则

群岛之间只有一条稳定航道。**潮门**每天开启两次，船队必须在潮退前驶出外港。

### 引航信号

| 信号 | 潮门状态 | 船队行动 |
| --- | --- | --- |
| 白灯 | 平潮 | 按序通行 |
| 青灯 | 涨潮 | 在浮标外等候 |
| 赤灯 | 封航 | 折返避风港 |

### 出海次序

守塔人将这套规矩称为 *候潮礼*。先辨灯色，后解缆绳。`,
 `flowchart LR
 A[抵达潮门] --> B{白灯亮起？}
 B -->|是| C[通过航道]
 B -->|否| D[等待或返航]`],
 ['白塔港布局','线框图',`## 白塔港

**灯塔**是海湾的最高点。塔下的长阶穿过市集，把钟楼和南面的码头连在一起。

### 港区分布

沿北岸到南岸排列，图中只示意位置关系。`,
 `block
 columns 3
 tower["灯塔 · 北岸"]:3
 office["钟楼"] street["市集长阶"] depot["盐仓"]
 west["西栈桥"] dock["渡船码头"] east["东栈桥"]
 bay["外港 · 南岸"]:3`],
 ['雾海诸岛','思维导图',`## 雾海诸岛

岛民按航程把群岛划分为**内环**和**外环**。两地往来取决于潮门和引航人。

### 地理与人文

*白塔港* 是内环唯一的补给港。`,
 `mindmap
 root((雾海诸岛))
   内环
     白塔港
     盐岛
   外环
     寒礁
     雾灯屿
   行会
     守塔人
     引航人`],
]
const code=(await build({stdin:{contents:'import {renderDiagram} from "./src/components/editor/live/diagram"; window.draw=renderDiagram',resolveDir:root,loader:'ts'},tsconfig:resolve(root,'tsconfig.json'),bundle:true,write:false,minify:true,platform:'browser'})).outputFiles[0].text
const browser=await chromium.launch()
try{
 const page=await browser.newPage()
 await page.setContent('<!doctype html><style>'+tokens+'</style>')
 await page.addScriptTag({content:code})
 for(const doc of docs){
  doc[4]=marked.parse(doc[2],{gfm:true})
  for(const theme of ['ink','paper']){
   const result=await page.evaluate(async ({theme,source})=>{
    document.documentElement.className=theme
    const el=document.createElement('div');el.className='cm-md-diagram-canvas';el.__diagram={source}
    document.body.append(el)
    try{return await window.draw(source)}finally{el.remove()}
   },{theme,source:doc[3]})
   if(!result?.svg)throw Error(theme+': '+result?.error)
   doc.push(result.svg)
  }
 }
}finally{await browser.close()}
const seal=(await read('../assets/seal-mark-ink.svg')).replace('#e07a5f','currentColor')
const data=JSON.stringify({icons,docs,seal}).replaceAll('<','\\u003c')
const html=`<!doctype html>
<html lang="zh-CN" class="ink"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>导入作品 · 交互设计稿 v4 | 玄印写作</title>
<style>${tokens}
${await read('review.css')}
${await read('parallel.css')}</style></head>
<body><div id="review"></div><div id="batchBar" hidden></div><main id="canvas"></main><dialog id="sheet"></dialog><div id="toast" role="status"></div>
<script>const {icons,docs,seal}=${data}
${await read('catalog.js')}
${await read('sources.js')}
${await read('motion.js')}
${await read('review.js')}
${await read('parallel.js')}
preset(location.hash.slice(1))</script></body></html>`
await writeFile(resolve(dir,'index.html'),html)
console.log('Built preview',Buffer.byteLength(html),'bytes,',docs.length*2,'Mermaid renders')
