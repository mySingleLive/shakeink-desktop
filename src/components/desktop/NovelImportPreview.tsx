"use client"

import {createElement,useEffect,useMemo,useRef,useState,type ComponentProps,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {ArrowLeft,ArrowRight,ChevronLeft,Eye,LoaderCircle} from 'lucide-react'
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog'
import {Button} from '@/components/ui/button'
import {ChatDiagram} from '@/components/chat/ChatDiagram'
import {renderMarkdownBlocks} from '@/lib/markdown'
import {useNovelImportStore} from '@/lib/desktop/novel-import'
import type {WizardCandidate} from '@desktop/shared/novel-import-wizard'

export type PreviewItem={name:string;group?:string;status:string}&({index:number}|{candidateId:string})
export const candidateInfo=(c:WizardCandidate,unit:string|null='章')=>[
 c.sceneHint,
 c.itemType,
 c.aliases.length?'又名 '+c.aliases.join('、'):'',
 c.chapterCount&&unit?'出场 '+c.chapterCount+' '+unit:'',
 c.sources.map(source=>source==='body'?'正文':'资料').join('和')
].filter(Boolean).join(' · ')

/** Read-only IPC does not join the mutation queue, mark the import busy or replace the current view. */
async function readPage(session:string,item:PreviewItem,offset=0,retry=true):Promise<{text:string;offset:number;total:number}> {
 const view=useNovelImportStore.getState().view
 if(!view||view.id!==session||!window.desktop?.novelImport)throw Error()
 const scope={id:view.id,revision:view.revision,offset}
 const {preview}=await window.desktop.novelImport('index' in item
  ?{type:'wizard-read-chapter',...scope,index:item.index}
  :{type:'wizard-read-artifact',...scope,candidateId:item.candidateId}).catch(async error=>{
   const current=useNovelImportStore.getState().view
   if(retry&&current?.id===session&&current.revision>view.revision&&current.wizard?.step===view.wizard?.step)return {preview:await readPage(session,item,offset,false)}
   throw error
  })
 if(!preview||useNovelImportStore.getState().view?.id!==session||preview.offset!==offset)throw Error()
 return preview
}
function HoverCard({host,name,info,status,preview,error}:{host:HTMLElement;name:string;info:string;status:string;preview?:PreviewItem;error?:string}){
 const [excerpt,setExcerpt]=useState('')
 const root=host.closest('.ni-dialog')
 const row=host.getBoundingClientRect(),dialog=root?.getBoundingClientRect()
 const key=preview&&('index' in preview?preview.index:preview.candidateId)
 useEffect(()=>{
  const view=useNovelImportStore.getState().view
  if(!view||!preview)return
  let alive=true
  void readPage(view.id,preview).then(page=>{
   if(alive)setExcerpt(page.text.slice(0,200).replace(/[#*`]/g,'').trim().slice(0,112))
  }).catch(()=>{})
  return ()=>{alive=false}
 },[key])
 if(!root||!dialog)return null
 const left=Math.min(Math.max(6,row.left-dialog.left+30),Math.max(6,dialog.width-328))
 const top=row.bottom-dialog.top+4
 return createPortal(<div role="tooltip" className="ni-hover" style={{left,...(top+200>dialog.height?{bottom:dialog.bottom-row.top+4}:{top})}}>
  <div><b>{name}</b><span>{status}</span></div><small>{info}</small>
  {excerpt&&<p>{excerpt}</p>}{error&&<p className="ni-error-text">{error}</p>}
 </div>,root)
}

type RowProps=Omit<ComponentProps<'div'>,'title'>&{name:string;info:string;status:string;preview?:PreviewItem;error?:string;activate?():void}
/** Keep row text compact, show details on pointer dwell or keyboard focus. */
export function InfoRow({name,info,status,error,preview,activate,children,...props}:RowProps){
 const ref=useRef<HTMLDivElement>(null),timer=useRef<number|undefined>(undefined)
 const [open,setOpen]=useState(false)
 const hide=()=>{clearTimeout(timer.current);setOpen(false)}
 const show=()=>{clearTimeout(timer.current);timer.current=window.setTimeout(()=>setOpen(true),300)}
 useEffect(()=>()=>clearTimeout(timer.current),[])
 useEffect(()=>{
  if(!open)return
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.stopImmediatePropagation();event.preventDefault();hide()}}
  window.addEventListener('keydown',escape,true)
  document.addEventListener('scroll',hide,true)
  return ()=>{window.removeEventListener('keydown',escape,true);document.removeEventListener('scroll',hide,true)}
 },[open])
 return <div {...props} ref={ref} data-info-row tabIndex={0} aria-label={name+'，'+status+'，'+info}
  onMouseEnter={show} onMouseLeave={hide} onFocus={e=>{if(e.target===e.currentTarget)show()}} onBlur={hide}
  onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();hide();activate?.()}}}
  onClick={e=>{hide();if(e.currentTarget.contains(e.target as Node)&&!(e.target as HTMLElement).closest('input,button,label,select,[role=combobox]'))activate?.()}}>
  {children}
  {open&&ref.current&&<HoverCard host={ref.current} {...{name,info,status,error,preview}}/>}
 </div>
}

/** Use the chat renderer and its diagram fallback. Only inert formatting nodes cross the HTML boundary.
 * Parsing in a template keeps embedded resources inactive. No attributes, custom elements or links are copied. */
const markup=new Set('p h1 h2 h3 h4 h5 h6 br hr pre code em strong del blockquote ul ol li table thead tbody tr th td'.split(' '))
function safeNodes(fragment:Node):ReactNode[]{
 return Array.from(fragment.childNodes,(node,index)=>{
  if(node.nodeType===Node.TEXT_NODE)return node.textContent
  if(node.nodeType!==Node.ELEMENT_NODE)return null
  const tag=node.nodeName.toLowerCase()
  if(!markup.has(tag))return tag==='span'||tag==='a'?node.textContent:null
  return createElement(tag,{key:index},tag==='br'||tag==='hr'?undefined:safeNodes(node))
 })
}
function MarkdownBody({text}:{text:string}){
 const nodes=useMemo(()=>{
  try {
   return renderMarkdownBlocks(text).map((block,index)=>{
    if(block.kind==='diagram')return <ChatDiagram key={index} source={block.source}/>
    const template=document.createElement('template')
    template.innerHTML=block.html
    return <div key={index}>{safeNodes(template.content)}</div>
   })
  }catch{return <pre>{text}</pre>}
 },[text])
 return <article className="markdown-body">{nodes}</article>
}
export function PreviewButton({name,onClick}:{name:string;onClick:NonNullable<ComponentProps<'button'>['onClick']>}){
 return <button type="button" className="ni-see" aria-label={'预览 '+name} onClick={onClick}><Eye/>预览</button>
}

export function Reader({items,start,onClose,unit='章'}:{items:PreviewItem[];start:number;onClose():void;unit?:string|null}){
 const [index,setIndex]=useState(start),[raw,setRaw]=useState(false),[reload,setReload]=useState(0)
 const [data,setData]=useState<{text:string;total:number}|null>(null),[failed,setFailed]=useState(false)
 const [session]=useState(()=>useNovelImportStore.getState().view?.id)
 const body=useRef<HTMLDivElement>(null)
 const item=items[index],chapter='index' in item
 useEffect(()=>{
  let live=true
  setFailed(false);setData(null)
  if(body.current)body.current.scrollTop=0
  void (async()=>{
   if(!session)throw Error()
   let offset=0
   while(live){
    const page=await readPage(session,item,offset)
    if(!live)return
    offset+=page.text.length
    setData(prev=>({text:(prev?.text??'')+page.text,total:page.total}))
    if(offset>=page.total||!page.text.length)break
   }
  })().catch(()=>{if(live)setFailed(true)})
  return ()=>{live=false}
 },[item,session,reload])
 const move=(delta:number)=>setIndex(i=>Math.min(items.length-1,Math.max(0,i+delta)))
 return <Dialog open onOpenChange={open=>{if(!open)onClose()}}>
  <DialogContent className="ni-dialog ni-reader chatpane" showCloseButton={false} onKeyDown={event=>{
   if(event.target instanceof HTMLSelectElement)return
   if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();move(event.key==='ArrowLeft'?-1:1)}
  }}>
   <header className="ni-header"><Button variant="ghost" onClick={onClose}><ChevronLeft/>返回列表</Button><DialogTitle>{chapter?'正文预览':'设定预览'}</DialogTitle>
    {!chapter&&<div className="ni-actions"><Button size="sm" variant="ghost" aria-pressed={!raw} onClick={()=>setRaw(false)}>排版</Button><Button size="sm" variant="ghost" aria-pressed={raw} onClick={()=>setRaw(true)}>源码</Button></div>}
   </header>
   <div className="ni-body" ref={body}>
    <div className="ni-page">
     <DialogDescription>{[item.group,item.status,data&&data.total.toLocaleString()+' 字符'].filter(Boolean).join(' · ')}</DialogDescription>
     <h2>{item.name}</h2>
     {failed?<div role="alert">无法读取当前内容。<Button variant="outline" onClick={()=>setReload(v=>v+1)}>重试</Button></div>:!data?<LoaderCircle className="ni-spinner"/>:!data.text?<p>暂无可预览内容</p>:chapter||raw?<pre>{data.text}</pre>:<MarkdownBody text={data.text}/>}
    </div>
   </div>
   {(!chapter||unit)&&<footer className="ni-footer">
    {!chapter&&<select value={index} aria-label="设定目录" onChange={e=>setIndex(Number(e.target.value))}>{items.map((p,i)=><option value={i} key={i}>{p.group? p.group+' / ':''}{p.name}</option>)}</select>}
    <span>{index+1} / {items.length}</span>
    <Button variant="outline" disabled={!index} onClick={()=>move(-1)}><ArrowLeft/>上一{chapter?unit:'篇'}</Button>
    <Button variant="outline" disabled={index===items.length-1} onClick={()=>move(1)}>下一{chapter?unit:'篇'}<ArrowRight/></Button>
   </footer>}
  </DialogContent>
 </Dialog>
}
