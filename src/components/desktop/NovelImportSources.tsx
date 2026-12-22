"use client"

import {useEffect,useLayoutEffect,useRef,useState,type DragEvent} from 'react'
import {ArrowRight,FileText,FileUp,Folder,FolderOpen,LoaderCircle,Undo2,X} from 'lucide-react'
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog'
import {PreviewButton} from './NovelImportPreview'
import {Button} from '@/components/ui/button'
import {SelectField} from '@/components/ui/select-field'
import {appendNovelImport,mutateNovelImport,readWizardSources,useNovelImportStore} from '@/lib/desktop/novel-import'
import {WORK_ENTRY_MAX_PATHS} from '@desktop/shared/work-entry'
import type {ImportView,ImportFileView,ImportSourcePage} from '@desktop/shared/novel-import'

const ENCODING_OPTIONS=['utf-8','utf-16le','utf-16be','gb18030'].map(e=>({value:e,label:e.toUpperCase()}))
const formats='TXT · Markdown · EPUB · PDF · Word · HTML'
type SourceNotice={name:string;hint:string}
type SourceProps={view:ImportView|null;entry?:boolean;busy:boolean;onStop():void;onReviewPdf(file:ImportFileView):void}

// A file can keep its id while the decoded text changes.
function sourceKey(session:string,file:ImportFileView){
 return JSON.stringify([session,file.id,file.hash,file.encoding,file.characters])
}

/** Step 1 chooses and trims the actual files. Step 2 keeps encoding and PDF decisions available. */
export function NovelImportSources({view,entry=false,busy,onStop,onReviewPdf}:SourceProps){
 const [draft,setDraft]=useState<string>(),[folder,setFolder]=useState(''),[notice,setNotice]=useState<SourceNotice>()
 const [reading,setReading]=useState(false),[dragging,setDragging]=useState(false),depth=useRef(0)
 const [encoding,setEncoding]=useState(''),[removed,setRemoved]=useState<string[]>([])
 const [unchecked,setUnchecked]=useState(new Set<string>())
 const [preview,setPreview]=useState<{source:string;trigger:HTMLButtonElement}>()
 const files=view?.files??[],visible=files.filter(f=>f.included&&!f.error),errors=files.filter(f=>!!f.error)
 const shown=entry?visible:files.filter(f=>!f.error&&(f.included||unchecked.has(f.id)))
 const excluded=files.filter(f=>!f.included&&!f.error&&!unchecked.has(f.id))
 const first=visible[0]
 const activeFile=preview&&view&&!entry?shown.find(f=>sourceKey(view.id,f)===preview.source):undefined
 useEffect(()=>{if(preview&&!activeFile)setPreview(undefined)},[preview,activeFile])
 function openPreview(file:ImportFileView,trigger:HTMLButtonElement){
  if(view)setPreview({source:sourceKey(view.id,file),trigger})
 }
 const include=async(fileId:string,checked:boolean)=>{
  if(await mutateNovelImport({type:'include',fileId,included:checked})){
   setUnchecked(current=>{const next=new Set(current);if(checked)next.delete(fileId);else next.add(fileId);return next})
  }
 }
 const undo=removed.map(id=>excluded.find(f=>f.id===id)).find(Boolean)??excluded.at(-1)
 const pending=busy||reading
 const generation=useRef(0)
 useEffect(()=>()=>{generation.current++},[])
 const current=(token:number)=>{
  const state=useNovelImportStore.getState()
  return generation.current===token&&state.open&&state.picking===entry&&(!view||state.view?.id===view.id&&state.view.wizard?.step==='files')
 }
 const title=draft??view?.title??''
 const select=async(input:{kind:'folder'|'files'}|{paths:string[]})=>{
  if(pending)return
  const bridge=window.desktop
  if(!bridge?.workEntry){
   if('kind' in input&&view)await appendNovelImport(input.kind)
   else setNotice({name:'无法打开来源',hint:'请在桌面应用中选择文件。'})
   return
  }
  const token=++generation.current
  setReading(true);setNotice(undefined)
  let choiceId:string|undefined
  try {
   const choice=await bridge.workEntry({type:'choose',...input})
   if(!choice)return
   choiceId=choice.id
   if(!current(token))return
   const {probe}=choice
   if(probe.kind!=='novel'||!probe.novel){
    const hint=probe.kind==='empty'?'这个文件夹是空的':probe.kind==='work'||probe.kind==='work-incomplete'?'这是作品目录，请选择正文所在文件夹':probe.kind==='protected'?'这个位置受保护，请选择其他文件夹':probe.limited?'已达到扫描上限，请选择更具体的文件夹':'没有可导入的文件'
    setNotice({name:probe.folderName,hint});return
   }
   const suggested=(title.trim()||probe.novel.suggestedTitle||probe.folderName).slice(0,100)
   const confirmed=await bridge.workEntry({type:'confirm',id:choice.id,title:suggested})
   if(confirmed.kind!=='novel'){
    if(confirmed.kind==='empty')await bridge.workEntry({type:'revoke',target:confirmed.target})
    throw Error('所选来源已变化，请重新选择')
   }
   choiceId=undefined
   if(!current(token)){await bridge.workEntry({type:'drop',id:confirmed.source});return}
   const result=await readWizardSources(confirmed.source,suggested,!!view)
   if(!current(token)||!result?.view)return
   setFolder(view?'已选来源':probe.source==='files'?'已选文件':probe.folderName)
   setDraft(suggested)
  }catch(error){
   const message=error instanceof Error?error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u,'').replace(/^[A-Z_]+:/,''):'请重新选择文件或文件夹。'
   setNotice({name:'读取失败',hint:message})
  }finally{
   if(choiceId)void bridge.workEntry({type:'release',id:choiceId}).catch(()=>undefined)
   if(generation.current===token)setReading(false)
  }
 }
 const drop=(event:DragEvent)=>{
  event.preventDefault();setDragging(false);depth.current=0
  if(pending)return
  const paths=Array.from(event.dataTransfer.files,file=>window.desktop?.pathForFile?.(file)??'')
  if(!paths.length||paths.length>WORK_ENTRY_MAX_PATHS||paths.some(path=>!path)){
   setNotice({name:'无法读取拖入的来源',hint:paths.length>WORK_ENTRY_MAX_PATHS?'文件过多，请分次添加':'请使用本地文件或文件夹。'});return
  }
  void select({paths})
 }
 const buttons=<div className="ni-actions">
  <Button variant="outline" size="sm" disabled={pending} onClick={()=>void select({kind:'files'})}><FileText/>选择文件</Button>
  <Button variant="outline" size="sm" disabled={pending} onClick={()=>void select({kind:'folder'})}><FolderOpen/>{notice&&!visible.length?'更换文件夹':'选择文件夹'}</Button>
 </div>
 const continueImport=async()=>{
  if(entry){
   if(title.trim()!==view?.title&&!await mutateNovelImport({type:'set-title',title:title.trim()}))return
   useNovelImportStore.setState({picking:false})
  }else await mutateNovelImport({type:'wizard-next'})
 }
 const blocked=entry?!title.trim():visible.some(f=>f.requiresEncodingConfirmation||f.pdfReady===false)
 return <>
  <div className="ni-body">
   {entry?<label className="ni-field">作品名称<input aria-label="作品名称" placeholder="默认使用来源名称" value={title} maxLength={100} onChange={e=>setDraft(e.target.value)} disabled={pending}/></label>:<p>按列表顺序合并文件。可在这里核对编码和 PDF 图像页。</p>}
   <section className="ni-drop" data-dragging={dragging} aria-label="导入来源" aria-busy={reading}
    onDragEnter={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();depth.current++;setDragging(true)}}}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect=pending?'none':'copy'}}}
    onDragLeave={()=>{depth.current=Math.max(0,depth.current-1);if(!depth.current)setDragging(false)}} onDrop={drop}>
    {!shown.length?<div className="ni-empty" data-selected={!!notice}>
     {reading?<><LoaderCircle className="ni-spinner"/><h3 role="status">正在读取文件</h3></>:notice?<><Folder/><h3>{notice.hint}</h3><p>{notice.name} · 选择其他来源，或拖放到这里</p></>:<><FileUp/><h3>选择或拖放文件或文件夹</h3></>}
     <small>{formats}</small>{buttons}
    </div>:<>
     <div className="ni-drop-top"><FolderOpen/><b>{folder||'已选文件'}</b><small>可导入 {visible.length} 个文件</small>{buttons}</div>
     {notice&&<p role="status">{notice.name} · {notice.hint}</p>}
     <div className="ni-drop-list">{shown.map(file=><div className={'ni-file '+(file.included?'':'ni-muted')} key={file.id}>
      {!entry&&<input type="checkbox" aria-label={'纳入 '+file.name} disabled={pending} checked={file.included} onChange={e=>void include(file.id,e.target.checked)}/>}
      <span className="ni-format" data-format={file.format}>{file.format.toUpperCase()}</span>
      <div className="ni-file-meta"><strong>{file.name}</strong>
       <span>{file.characters.toLocaleString()} 字符{!entry&&file.encoding&&<> · {file.encoding.toUpperCase()}（自动识别） {encoding!==file.id&&<button type="button" className="ni-source-link" onClick={()=>setEncoding(file.id)}>编码不对？</button>}</>}</span>
       {encoding===file.id&&<label className="ni-check-line">改用<SelectField ariaLabel={file.name+' 编码'} value={file.encoding??''} onValueChange={value=>{setEncoding('');void mutateNovelImport({type:'set-encoding',fileId:file.id,encoding:value as 'utf-8'|'utf-16le'|'utf-16be'|'gb18030'})}} options={ENCODING_OPTIONS}/></label>}
       {!entry&&file.requiresEncodingConfirmation&&<Button size="sm" variant="outline" onClick={()=>void mutateNovelImport({type:'set-encoding',fileId:file.id,encoding:(file.encoding??'utf-8') as 'utf-8'|'utf-16le'|'utf-16be'|'gb18030'})}>确认编码</Button>}
       {!entry&&file.pdfInspection&&(file.pdfInspection.imagePageCount>0||file.pdfInspection.blocker||file.pdfSourceInvalidated)&&<div><small>{file.pdfInspection.blocker==='ocr-required'?'需先完成 OCR 或移除此文件':(file.pdfPendingPages??0)+' 页图像待核对'}</small> <Button variant="outline" size="sm" data-pdf-review-file-id={file.id} disabled={pending} onClick={()=>onReviewPdf(file)}>核对图像页</Button></div>}
      </div>
      {!entry&&<PreviewButton name={file.name} onClick={event=>openPreview(file,event.currentTarget)}/>}
      <button className="ni-remove"  type="button" aria-label={'移除 '+file.name} disabled={pending} onClick={async()=>{if(!file.included||await mutateNovelImport({type:'include',fileId:file.id,included:false})){
        setRemoved(r=>[file.id,...r.filter(id=>id!==file.id)]);setUnchecked(current=>{const next=new Set(current);next.delete(file.id);return next})
       }}}><X/></button>
     </div>)}</div>
     <div className="ni-drop-end">{reading?<><LoaderCircle className="ni-spinner"/>正在读取文件</>:<><FileUp/>可拖放文件或文件夹到此处 <small>{formats}</small></>}</div>
    </>}
   </section>
   <div className="ni-source-help">{!!visible.length&&<small>移除仅影响本次导入，原文件保持不变。</small>}{undo&&<Button size="sm" variant="ghost" disabled={pending} onClick={()=>void mutateNovelImport({type:'include',fileId:undo.id,included:true})}><Undo2/>撤销移除</Button>}</div>
   {!entry&&view&&first&&<FileOpening key={sourceKey(view.id,first)} session={view.id} file={first} onOpen={openPreview}/>}
   {view&&preview&&activeFile&&<FileReaderDialog session={view.id} fileId={activeFile.id} name={activeFile.name} trigger={preview.trigger} onClose={()=>setPreview(undefined)}/>}
   {!!errors.length&&<details><summary>有 {errors.length} 项未纳入导入，查看原因</summary>{errors.map(file=><p key={file.id}>{file.name} · {file.error}</p>)}</details>}
  </div>
  <footer className="ni-footer">{entry?<Button variant="ghost" disabled={pending} onClick={onStop}>取消</Button>
    :<><Button variant="ghost" disabled={pending} onClick={()=>useNovelImportStore.setState({picking:true})}>上一步</Button><span>已选 {visible.length} 个文件</span></>}<Button disabled={pending||!visible.length||blocked} onClick={()=>void continueImport()}>继续<ArrowRight/></Button></footer>
 </>
}

async function sourcePage(id:string,fileId:string,offset:number,limit=16384){
 const response=await window.desktop?.novelImport({type:'read-source',id,fileId,offset,limit})
 const current=useNovelImportStore.getState().view
 if(current?.id!==id||response?.source?.fileId!==fileId||response.source.offset!==offset)throw Error()
 return response.source
}

function FileOpening({session,file,onOpen}:{session:string;file:ImportFileView;onOpen(file:ImportFileView,trigger:HTMLButtonElement):void}){
 const [sample,setSample]=useState<ImportSourcePage>()
 const [clipped,setClipped]=useState(false)
 const text=useRef<HTMLSpanElement>(null)
 useEffect(()=>{
  let live=true
  void sourcePage(session,file.id,0,320).then(page=>{
   if(live&&page.text.trim())setSample(page)
  }).catch(()=>{}) // The row still offers the full reader and its retry action.
  return ()=>{live=false}
 },[session,file.id])
 useLayoutEffect(()=>{
  const content=text.current,frame=content?.parentElement
  if(!content||!frame)return
  // Watch the natural text height, which can change even when the three-line frame stays fixed.
  const measure=()=>setClipped(content.offsetHeight>frame.clientHeight)
  measure()
  const resize=new ResizeObserver(measure)
  resize.observe(content)
  return ()=>resize.disconnect()
 },[sample])
 if(!sample)return null
 return <button type="button" className="ni-file-sample" aria-haspopup="dialog" aria-label={'预览文件 '+file.name} onClick={event=>onOpen(file,event.currentTarget)}>
  <small>开头预览 · {file.name}</small>
  <span className="ni-sample-text" aria-hidden="true" data-fade={clipped||sample.text.length<sample.total}>
   <span ref={text}>{sample.text}</span>
  </span>
 </button>
}

/** Page large books by the returned UTF-16 boundary. Going back never guesses an offset. */
function FileReaderDialog({session,fileId,name,trigger,onClose}:{session:string;fileId:string;name:string;trigger:HTMLButtonElement;onClose():void}){
 const [offsets,setOffsets]=useState([0]),[page,setPage]=useState<ImportSourcePage>(),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0)
 const body=useRef<HTMLDivElement>(null)
 const close=useRef<HTMLButtonElement>(null)
 const offset=offsets.at(-1)!
 useEffect(()=>{
  let live=true
  setPage(undefined);setFailed(false)
  if(body.current)body.current.scrollTop=0
  void sourcePage(session,fileId,offset).then(value=>{if(live)setPage(value)}).catch(()=>{if(live)setFailed(true)})
  return ()=>{live=false}
 },[session,fileId,offset,attempt])
 const end=offset+(page?.text.length??0)
 return <Dialog open onOpenChange={open=>{if(!open)onClose()}}>
  <DialogContent className="ni-dialog ni-reader ni-file-reader chatpane" forceOverlay showCloseButton={false}
   initialFocus={close} finalFocus={()=>trigger.isConnected?trigger:false}>
   <header className="ni-header">
    <Button variant="ghost" onClick={onClose}>返回列表</Button><DialogTitle>文件预览</DialogTitle>
    <Button ref={close} className="ni-file-close" variant="ghost" size="icon-sm" aria-label="关闭文件预览" title="关闭文件预览" onClick={onClose}><X/></Button>
   </header>
   <div className="ni-body" ref={body} tabIndex={0} role="region" aria-label="文件正文"><div className="ni-page">
    <DialogDescription>{name}</DialogDescription>
    {failed?<div role="alert">文件读取失败。<Button variant="outline" onClick={()=>{body.current?.focus({preventScroll:true});setAttempt(a=>a+1)}}>重试</Button></div>:page?<pre>{page.text}</pre>:<LoaderCircle className="ni-spinner"/>}
   </div></div>
   <footer className="ni-footer">
    <span aria-live="polite">{page&&`第 ${offset+1}–${end} 字符 · 共 ${page.total} 字符`}</span>
    <Button variant="outline" disabled={offsets.length===1} onClick={()=>setOffsets(all=>all.slice(0,-1))}>上一页</Button>
    <Button variant="outline" disabled={!page||!page.text||end>=page.total} onClick={()=>setOffsets(all=>[...all,end])}>下一页</Button>
   </footer>
  </DialogContent>
 </Dialog>
}
