import {WIZARD_STEPS,WIZARD_STEP_TITLES,normalizeWizardName,type WizardStep,type WizardCandidate} from '@desktop/shared/novel-import-wizard'
import {WIZARD_IMAGE_LABELS as SHARED_IMAGE_LABELS,WIZARD_LIMITS,WIZARD_IMAGE_KINDS,WIZARD_IMAGE_OWNER,type WizardImageKind,type WizardTask} from '@desktop/shared/novel-import-wizard'

/** Pure view selectors for the import wizard. Every string comes from real wizard state. */
export const WIZARD_IMAGE_LABELS:Record<WizardImageKind,string>=SHARED_IMAGE_LABELS
export const WIZARD_ENTITY_LABELS={character:'角色',scene:'场景',item:'物品',world:'世界观'} as const
export type WizardEntityKind=keyof typeof WIZARD_ENTITY_LABELS
export const wizardStepNumber=(step:WizardStep)=>WIZARD_STEPS.indexOf(step)+1

export function wizardTaskBarText(input:{step:WizardStep;title:string;waiting:boolean;paused:boolean}){
 return `导入作品 · 第 ${wizardStepNumber(input.step)} 步 ${WIZARD_STEP_TITLES[input.step]}${input.paused?' · 已暂停':input.waiting?' · 等待确认':''} · ${input.title||'未命名作品'}`
}
export function wizardStageText(step:WizardStep,stage:number,stageTitle:string){return `阶段 ${stage+1} / 7 · ${stageTitle} · 第 ${wizardStepNumber(step)} / ${WIZARD_STEPS.length} 步`}

export function wizardImportButton(kind:WizardEntityKind,selected:number,images:readonly WizardImageKind[]){
 if(!selected)return '跳过'
 const owned=images.filter(image=>WIZARD_IMAGE_OWNER[image]===kind).map(image=>WIZARD_IMAGE_LABELS[image])
 return kind==='world'?`导入 ${selected} 项世界观`:`导入 ${selected} 个${WIZARD_ENTITY_LABELS[kind]}${owned.length?'并生成'+owned.join('与'):''}`
}
export const wizardAnalyzeButton=(hasModel:boolean)=>hasModel?'允许分析并导入':'开始导入'

/** Name or alias substring match on normalized text. */
export function wizardCandidateMatches(candidate:Pick<WizardCandidate,'name'|'aliases'>,query:string){
 const q=normalizeWizardName(query);if(!q)return true
 return [candidate.name,...candidate.aliases].some(name=>normalizeWizardName(name).includes(q))
}
/** While searching, a volume checkbox only toggles the chapters that match. */
export function wizardVolumeToggle<T extends {title:string}>(chapters:readonly T[],query:string):T[]{
 const q=query.trim();return q?chapters.filter(c=>c.title.includes(q)):[...chapters]
}

type WizardChapter={title:string;volume?:string;parents?:readonly {title:string;start:number}[]}
type ChapterNode={id:string;parentId?:string;title:string;index?:number}
// These labels are for counting only. Structure and titles always come from the original import.
function headingUnit(title:string){
 const text=title.normalize('NFKC').replace(/^[\s#*]+/u,'')
 const match=text.match(/^(?:第?\s*[0-9零〇一二三四五六七八九十百千万萬两兩廿卅上下中前后後]+\s*([集部卷篇章回目节節])|([集部卷篇章回目节節])\s*第?\s*[0-9零〇一二三四五六七八九十上下中])/u)
 return match?.[1]??match?.[2]
}
export function wizardLeafUnit(chapters:readonly WizardChapter[]){
 if(chapters.length===1&&chapters[0].title==='未分章正文')return null
 for(const chapter of chapters){
  const unit=headingUnit(chapter.title)
  if(unit)return unit
 }
 return '章'
}
export const wizardHasPreface=(chapters:readonly WizardChapter[])=>chapters[0]?.title==='正文序言'
export function wizardChapterTree(chapters:readonly WizardChapter[],selected?:ReadonlySet<number>){
 const nodes:ChapterNode[]=[],seen=new Set<string>(),counts=new Map<string,Set<string>>()
 const leafUnit=wizardLeafUnit(chapters),unheaded=leafUnit===null
 let legacyStart=0
 const leaves=chapters.map(({title,volume,parents},index)=>{
  if(!index||chapters[index-1].parents||chapters[index-1].volume!==volume)legacyStart=index
  const path=parents??(volume?[{title:volume,start:legacyStart}]:[])
  let parentId:string|undefined
  for(const [depth,parent] of path.entries()){
   // Offsets identify siblings even when titles repeat across books or within the same book.
   const id:string=(parentId??(parents?'source':'legacy'))+'/'+parent.start
   if(!seen.has(id)){
    nodes.push({id,parentId,title:parent.title})
    seen.add(id)
   }
   if(!selected||selected.has(index)){
    const label=parents?headingUnit(parent.title)??(depth===0&&path.length>1?'部':'卷'):'卷'
    if(!counts.has(label))counts.set(label,new Set())
    counts.get(label)!.add(id)
   }
   parentId=id
  }
  const name=unheaded?'正文':title
  nodes.push({id:String(index),parentId,title:name,index})
  return {index,name,group:path.map(parent=>parent.title).join(' / ')}
 })
 const groups=Array.from(counts,([label,ids])=>ids.size+' '+label),unit=leafUnit??'章'
 const preface=wizardHasPreface(chapters),includePreface=preface&&(!selected||selected.has(0))
 const count=(selected?.size??chapters.length)-Number(includePreface)
 const totals=unheaded?['未分章']:[...(includePreface?['序言']:[]),...groups,...(count?[count+' '+unit]:[])]
 return {nodes,leaves,unheaded,preface,groups,unit,totals}
}

export function wizardProgressText(tasks:readonly Pick<WizardTask,'kind'|'state'|'imageKind'>[],options:{paused:boolean;entities:number}){
 const entity=tasks.filter(t=>t.kind!=='image'),done=entity.filter(t=>t.state==='done').length
 const failed=tasks.filter(t=>t.state==='failed').length,skipped=entity.filter(t=>t.state==='skipped').length
 const images=WIZARD_IMAGE_KINDS.filter(kind=>tasks.some(t=>t.imageKind===kind)).map(kind=>` · ${WIZARD_IMAGE_LABELS[kind]} ${tasks.filter(t=>t.imageKind===kind&&t.state==='done').length} / ${options.entities}`).join('')
 return `${options.paused?'已暂停 · ':''}已完成 ${done} / ${options.entities}${images}${failed?` · ${failed} 项失败`:''}${skipped?` · ${skipped} 项已跳过`:''}`
}

/** Estimated staged image bytes for a selection; the controller enforces the same limit. */
export function wizardImageEstimate(selected:Partial<Record<'character'|'scene'|'item',number>>,images:Record<WizardImageKind,boolean>){
 const bytes=WIZARD_IMAGE_KINDS.filter(kind=>images[kind]).reduce((sum,kind)=>sum+(selected[WIZARD_IMAGE_OWNER[kind]]??0)*WIZARD_LIMITS.estimatedImageBytes,0)
 return {bytes,allowed:bytes<=WIZARD_LIMITS.sessionImageBytes}
}

/** docs/617: images a saved import will make in the background — one per successfully imported entity and chosen kind. */
export function wizardQueuedImageCount(w:{deferredImages?:Partial<Record<'character'|'scene'|'item',{images:WizardImageKind[]}>>;candidates:Partial<Record<string,WizardCandidate[]>>;tasks:Pick<WizardTask,'kind'|'candidateId'|'state'>[]}){
 let n=0
 for(const owner of ['character','scene','item'] as const){const d=w.deferredImages?.[owner];if(!d)continue
  const ids=new Set((w.candidates[owner]??[]).filter(c=>c.selected).map(c=>c.id))
  n+=w.tasks.filter(t=>t.kind==='entity'&&t.state==='done'&&!!t.candidateId&&ids.has(t.candidateId)).length*d.images.length}
 return n
}
/** The note under the image options. Queued sessions generate after saving; older sessions keep their wording. */
export function wizardImageOptionNote(kind:'character'|'scene'|'item',modelName:string|undefined,queued:boolean,issue?:'unselected'|'disabled'){
 const label=WIZARD_ENTITY_LABELS[kind]
 if(!modelName)return issue==='unselected'?'已添加图像模型，但尚未选择默认文生图模型。':issue==='disabled'?'默认文生图模型已停用。':'尚未配置图像模型。'
 return queued?`作品保存后，在后台空闲时为每个导入成功的${label}各生成一张，不占用导入时间。勾选并开始导入即允许把外观描述发送给图像模型 ${modelName}；描述不足时也会发送该条目的简介、行为或场景背景，线索不足则跳过。`
  :`为每个导入成功的${label}各生成一张。勾选并开始导入即允许把外观描述发送给图像模型 ${modelName}；之后可在面板重新生成。`
}

/** A due retry stays in the queue until the worker really takes it. Never synthesize a running batch. */
export function wizardState(task:Pick<WizardTask,'state'|'autoRetries'|'retryAt'>) {
 if(task.state==='waiting'&&task.retryAt!==undefined)return 'retryWait'
 if(task.state==='running'&&task.autoRetries)return 'retrying'
 return task.state
}
export type DisplayTaskState=ReturnType<typeof wizardState>
export function wizardTaskSummary(tasks:readonly Parameters<typeof wizardState>[0][]) {
 const counts={total:tasks.length,finished:0,waiting:0,running:0,retryWait:0,retrying:0,done:0,failed:0,skipped:0,paused:0}
 for(const task of tasks)counts[wizardState(task)]++
 counts.finished=counts.done+counts.skipped+counts.failed
 return counts
}

/** Preserve source order within each branch. Filtering reveals ancestors without changing the user's folds. */
export function wizardTreeRows<T extends {id:string;parentId?:string}>(list:readonly T[],closed:ReadonlySet<string>,matches?:(item:T)=>boolean,showWholeMatch=false,foldMatches=false){
 const byId=new Map(list.map(item=>[item.id,item]))
 const children=new Map<string|undefined,T[]>()
 for(const item of list){
  const key=item.parentId&&byId.has(item.parentId)?item.parentId:undefined
  if(!children.has(key))children.set(key,[])
  children.get(key)!.push(item)
 }
 type Row={node:T;depth:number;leaves:string[];open:boolean;branch:boolean}
 const rows:Row[]=[]
 const visit=(node:T,depth:number,parentMatch=false):string[]=>{
  const direct=parentMatch||!matches||matches(node)
  const nested=children.get(node.id)??[],start=rows.length
  const row:Row={node,depth,leaves:[],branch:!!nested.length,open:!!matches&&!foldMatches||!closed.has(node.id)}
  rows.push(row)
  row.leaves=nested.length?nested.flatMap(child=>visit(child,depth+1,showWholeMatch&&direct)):direct?[node.id]:[]
  if(!row.open)rows.length=start+1
  if(!row.leaves.length&&!direct&&rows.length===start+1)rows.pop()
  return row.leaves
 }
 for(const root of children.get(undefined)??[])visit(root,0)
 return rows
}
