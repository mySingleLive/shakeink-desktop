import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {TooltipProvider} from '../../src/components/ui/tooltip'
import {Toaster} from '../../src/components/ui/sonner'
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '../../src/components/ui/dialog'
import {ImportImageNotices,type ImportImageControl} from '../../src/components/desktop/ImportImageNotices'
import {ImportImageQueue} from '../../src/components/desktop/ImportImageQueue'
import {useImportImageNotices,showImportImageNotice,clearImportImageNotices} from '../../src/lib/desktop/import-image-notices'
import type {ImportImageStatus} from '../../desktop/service/import-image-queue-store'

/* docs/619 IIN-B*: the real dock (and, for wiring cases, the real ImportImageQueue scheduler) with synthetic statuses and
 * a synthetic page layout. Interfaces are fakes; this proves rendering, actions and layout rules, not the service. */
type Scene='none'|'composer'|'monaco'|'scroll-list'|'tall-editable'|'tiny-input'
declare global{interface Window{
 iin:{calls:{novelId:string;control:ImportImageControl}[];show(novelId:string,title:string,status:ImportImageStatus):void;entries():ReturnType<typeof useImportImageNotices.getState>['entries'];clear():void
  scene(s:Scene):void;dialog(open:boolean):void;composerHeight(px:number):void;unmount():void
  fetchLog:{method:string;url:string;body?:unknown}[];replies:{status:ImportImageStatus;runFail?:boolean;actFail?:boolean}}
 mountDock(o:{theme?:'paper'|'ink'}):void
 mountQueue(o:{theme?:'paper'|'ink';novel:{id:string;title:string};status:ImportImageStatus}):void
}}
const calls:Window['iin']['calls']=[]
let setScene:(s:Scene)=>void=()=>{},setDialog:(o:boolean)=>void=()=>{},root:ReturnType<typeof createRoot>|null=null

function Composer(){return <div data-testid="composer" style={{position:'fixed',left:20,right:20,bottom:18,border:'1px solid #ccc',borderRadius:14,background:'#fff'}}>
 <div className="chat-composer-editable" contentEditable suppressContentEditableWarning data-testid="composer-editable" style={{minHeight:52,maxHeight:420,overflowY:'auto',padding:'12px 14px 4px'}}></div>
 <div style={{display:'flex',justifyContent:'space-between',padding:'4px 8px 8px'}}><button type="button">标准模式</button><span><button type="button">DeepSeek</button> <button type="button" aria-label="发送" style={{width:28,height:28,borderRadius:14}}>↑</button></span></div>
</div>}
function SceneView({scene}:{scene:Scene}){
 if(scene==='composer')return <Composer/>
 if(scene==='monaco')return <div className="monaco-editor" style={{position:'fixed',inset:'60px 0 0 40%'}}><textarea data-testid="monaco-input" style={{position:'absolute',right:40,bottom:30,width:300,height:40}}/></div>
 if(scene==='scroll-list')return <div data-testid="list" style={{position:'fixed',inset:'60px 0 0 40%',overflowY:'auto'}}><div style={{height:3000,position:'relative'}}>{Array.from({length:100},(_,i)=><button key={i} type="button" style={{display:'block',width:'100%',height:30}}>消息 {i}</button>)}</div></div>
 if(scene==='tall-editable')return <div data-testid="tall-scroll" style={{position:'fixed',left:'40%',right:0,bottom:0,height:500,overflowY:'auto'}}><div contentEditable suppressContentEditableWarning data-testid="tall" style={{minHeight:1500}}>正文</div></div>
 if(scene==='tiny-input')return <input data-testid="tiny" style={{position:'fixed',right:40,bottom:30,width:2,height:2,padding:0,border:0}}/>
 return null
}
function Shell({children}:{children:React.ReactNode}){
 const [scene,set]=useState<Scene>('none'),[dialog,setD]=useState(false);setScene=set;setDialog=setD
 return <TooltipProvider><SceneView scene={scene}/>{children}
  <Dialog open={dialog} onOpenChange={setD}><DialogContent><DialogTitle>测试对话框</DialogTitle><DialogDescription>遮罩之下</DialogDescription></DialogContent></Dialog>
 </TooltipProvider>
}
function start(theme:'paper'|'ink'|undefined,node:React.ReactNode){
 document.documentElement.className=theme??'paper';const host=document.createElement('div');document.body.append(host)
 root=createRoot(host);flushSync(()=>root!.render(<Shell>{node}</Shell>))
}
window.iin={calls,show:(id,title,status)=>flushSync(()=>showImportImageNotice(id,title,status)),entries:()=>useImportImageNotices.getState().entries,clear:()=>flushSync(()=>clearImportImageNotices()),
 scene:s=>flushSync(()=>setScene(s)),dialog:o=>flushSync(()=>setDialog(o)),
 composerHeight:px=>{const el=document.querySelector<HTMLElement>('[data-testid="composer-editable"]')!;el.style.height=px+'px'},
 unmount:()=>flushSync(()=>root?.unmount()),fetchLog:[],replies:{status:null as unknown as ImportImageStatus}}
window.mountDock=o=>start(o.theme,<ImportImageNotices onAct={(novelId,control)=>calls.push({novelId,control})}/>)
window.mountQueue=o=>{
 window.iin.replies.status=o.status
 const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}})
 window.fetch=async(input,init)=>{const url=String(input),method=init?.method??'GET',body=init?.body?JSON.parse(String(init.body)):undefined;window.iin.fetchLog.push({method,url,body})
  const r=window.iin.replies
  if(url==='/api/novels')return json({novels:[o.novel]})
  if(method==='GET')return json(r.status)
  if(body?.action==='run'){if(r.runFail)return json({error:'失败'},500);return json({result:r.status.state==='active'?'done':r.status.state==='none'?'idle':'paused',status:r.status})}
  if(r.actFail)return json({error:'操作没有保存，请重试'},500)
  return json({status:r.status})}
 start(o.theme,<QueryClientProvider client={new QueryClient()}><ImportImageQueue/><Toaster richColors position="top-center"/></QueryClientProvider>)
}
