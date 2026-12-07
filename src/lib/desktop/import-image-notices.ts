import {create} from 'zustand'
import type {ImportImageStatus} from '@desktop/service/import-image-queue-store'
import {importImageNotice,importImageNoticeKind,type ImportImageNoticeKind} from '@/lib/desktop/import-image-queue'

/** docs/619: what the bottom-right dock shows, one entry per work. Only display state; the scheduler owns the queue. */
/** `announcement` is the title when the notice (kind) began; read once by screen readers, not on every progress update. */
export type ImportImageNoticeEntry={novelId:string;title:string;status:ImportImageStatus;kind:ImportImageNoticeKind;collapsed:boolean;seq:number;announcement:string}
export const useImportImageNotices=create<{entries:ImportImageNoticeEntry[]}>(()=>({entries:[]}))
let seq=0
const update=(fn:(entries:ImportImageNoticeEntry[])=>ImportImageNoticeEntry[])=>useImportImageNotices.setState(state=>({entries:fn(state.entries)}))

/** Same kind: new numbers, collapsed state kept. New or changed kind: expanded in place with a new seq (announced, timer restarted),
 * so a hidden notice opens itself when generation pauses or finishes. Any kind can be collapsed. */
export function showImportImageNotice(novelId:string,title:string,status:ImportImageStatus){
 const kind=importImageNoticeKind(status)
 if(!kind)return removeImportImageNotice(novelId)
 update(entries=>{
  const index=entries.findIndex(e=>e.novelId===novelId),old=entries[index]
  const next:ImportImageNoticeEntry=old&&old.kind===kind?{...old,title,status}:{novelId,title,status,kind,collapsed:false,seq:++seq,announcement:importImageNotice(title,status)?.title??''}
  if(index<0)return [...entries,next]
  const copy=entries.slice();copy[index]=next;return copy
 })
}
const setCollapsed=(novelId:string,collapsed:boolean)=>update(entries=>entries.map(e=>e.novelId===novelId&&e.collapsed!==collapsed?{...e,collapsed}:e))
export const collapseImportImageNotice=(novelId:string)=>setCollapsed(novelId,true)
export const expandImportImageNotice=(novelId:string)=>setCollapsed(novelId,false)
export const removeImportImageNotice=(novelId:string)=>update(entries=>entries.some(e=>e.novelId===novelId)?entries.filter(e=>e.novelId!==novelId):entries)
export const clearImportImageNotices=()=>useImportImageNotices.setState({entries:[]})
