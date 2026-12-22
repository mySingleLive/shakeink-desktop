// Counts only. Real text, identifiers and database contents stay in this isolated process.
import {resolve} from 'node:path'
import {stat} from 'node:fs/promises'
import {Workspaces} from '../desktop/service/workspaces'
import {loadDatabaseSeed} from '../desktop/service/database/seed'
import {prisma} from '../src/lib/db'
import {validatePlanning} from '../src/lib/planning/domain'
import {readNovelImportRecord} from '../desktop/service/novel-import-publish'
import {storedChapterProse} from '../tests/helpers/import-stored-prose'
import {importVolumeGroups} from '../desktop/core/novel-import-chapters'
import {IMPORT_TARGETS,type ImportSession,type ImportArtifact} from '../desktop/shared/novel-import'
import {inspectField,inspectMarkdown,markdownSummary} from './audit-volume-markdown'
import {auditNarratives} from './audit-volume-narrative'
import {auditVolumeEntities} from './audit-volume-entities'

export function auditCharacterWriting(rows:{bio:string;personality:string}[]){
 const range=(values:number[])=>{
  const sorted=values.sort((a,b)=>a-b)
  return {min:sorted[0],median:sorted.length?(sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2:undefined,max:sorted.at(-1)}
 }
 const checked=rows.map(({bio,personality})=>{
  const len=[...bio].length,md=inspectField(personality)
  const quote=/^>\s+/mu.test(personality)
  const plain=len>0&&len<=80&&!/[\r\n\u2028\u2029#*`~|<>[\]]/u.test(bio)
  const prose=/[\p{L}\p{N}]/u.test(personality.replace(/^#{1,6}\s+.*$/gmu,''))
  const valid=plain&&prose&&personality.length<=2000&&personality.isWellFormed()&&!md.empty&&!md.unclosed&&!md.leakedMarkup&&!md.placeholder&&md.headings
  return {len,plain,valid,quote,...md}
 })
 return {total:rows.length,bio:range(checked.map(c=>c.len)),description:range(rows.map(c=>[...c.personality].length)),
  plain:checked.filter(c=>c.plain).length,valid:checked.filter(c=>c.valid).length,
  headings:checked.filter(c=>c.headings).length,strong:checked.filter(c=>c.strong).length,
  lists:checked.filter(c=>c.list).length,tables:checked.filter(c=>c.table).length,quotes:checked.filter(c=>c.quote).length,
  rich:checked.filter(c=>c.headings&&c.strong&&(c.list||c.table||c.quote)).length}
}

type Note=(event:string,data:object)=>void
function fields(data:unknown):string[]{
 if(typeof data==='string')return [data]
 return data&&typeof data==='object'?Object.values(data).flatMap(fields):[]
}
function independentSource(text:string){
 const chapters:string[][]=[]
 for(const line of text.split(/\r\n?|\n/u)){
  const s=line.trim()
  if(/^第一部总结/u.test(s))break
  if(/^第[\d零〇一二三四五六七八九十百千万两]+章/u.test(s))chapters.push([])
  else if(s&&chapters.length)chapters.at(-1)!.push(s)
 }
 return chapters
}
const noLayout=(s:string)=>s.replace(/[\s　]/gu,'')
// The writer escapes block-leading punctuation. Never discard an author's literal backslash.
const escapedBlock=/^\\(?:#|>|[-+*][\t ]|\d+[.)](?:[\t ]|$)|[-=*_][\t \-=*_]*$|<|\||`{3}|~{3})/u
export function compareChapterText(text:string,chapters:{content:string}[]){
 const source=independentSource(text)
 let originals=0,escaped=0
 for(const [i,{content}] of chapters.entries()){
  if(!source[i])continue
  const expected=noLayout(source[i].join(''))
  if(noLayout(content)===expected){originals++;escaped++;continue}
  let offset=0
  const matches=content.split(/\n\n/u).every(paragraph=>{
   const remove=expected[offset]!=='\\'&&escapedBlock.test(paragraph)
   const actual=noLayout(remove?paragraph.slice(1):paragraph)
   if(!expected.startsWith(actual,offset))return false
   offset+=actual.length
   return true
  })
  if(matches&&offset===expected.length)escaped++
 }
 return {originals,escaped,independent:source.length}
}

type StoredRecord={id:string;materials:ImportArtifact[];originalProse:string;workingProse:string;semanticVersion?:1}
const ids=(rows:{id:string}[])=>new Set(rows.map(r=>r.id))
async function readStorage(novelId:string,snapshot:ImportSession,text:string){
 const where={novelId}
 const vols=await prisma.volume.findMany({where,orderBy:{index:'asc'},include:{chapters:{orderBy:{index:'asc'}}}})
 const chapters=vols.flatMap(v=>v.chapters),expected=storedChapterProse(snapshot)
 const matches=chapters.filter((c,i)=>c.content===expected[i]&&c.title===snapshot.chapters[i]?.title).length
 const {originals,escaped,independent}=compareChapterText(text,chapters)
 const record=await readNovelImportRecord(novelId)
 const row=await prisma.contentVersion.findFirst({where:{targetType:'NOVEL_IMPORT',targetId:novelId},orderBy:{version:'desc'}})
 const saved=row?.snapshot as unknown as StoredRecord|undefined
 const materials=saved?.materials??[]
 const actors=await prisma.character.findMany({where}),places=await prisma.scene.findMany({where}),items=await prisma.item.findMany({where})
 const worlds=await prisma.world.findMany({where}),settings=await prisma.setting.findMany({where})
 const theme=await prisma.theme.findUnique({where}),tropes=await prisma.trope.findMany({where})
 const clues=await prisma.foreshadow.findMany({where}),touches=await prisma.foreshadowTouch.findMany({where})
 const references=await prisma.foreshadowReference.findMany({where})
 const planning=validatePlanning((await prisma.planningDocument.findUniqueOrThrow({where})).data)
 // Each chapter outline creates an extra planning card; only imported narrative cards are narrative output.
 const narratives=planning.cards.filter(c=>c.id.startsWith('import-narrative-'))
 const scene=ids(places),world=ids(worlds),setting=ids(settings),foreshadow=ids(clues),chapter=ids(chapters),touch=ids(touches)
 const orphans=places.filter(p=>p.parentId&&!scene.has(p.parentId)).length+worlds.filter(w=>w.parentId&&!world.has(w.parentId)).length+
  settings.filter(s=>(s.worldId&&!world.has(s.worldId))||(s.parentId&&!setting.has(s.parentId))).length+
  touches.filter(t=>!foreshadow.has(t.foreshadowId)||t.chapterId&&!chapter.has(t.chapterId)).length+
  references.filter(r=>!touch.has(r.touchId)||!chapter.has(r.targetId)).length
 const detailed=chapters.filter(c=>!!c.outline?.trim()).length
 const deposited={character:actors.length,scene:places.length,item:items.length,world:worlds.length,settings:settings.filter(s=>s.worldId).length,
  style:settings.filter(s=>s.type==='STYLE').length,theme:Number(!!theme?.synopsis),goldenFinger:settings.filter(s=>s.type==='GOLD_FINGER').length,
  thrill:tropes.filter(t=>t.kind==='SATISFACTION').length,tear:tropes.filter(t=>t.kind==='TEAR').length,
  worldline:planning.events.length,narrative:narratives.length,outline:detailed,foreshadow:clues.length,touches:touches.length,references:references.length}
 const artifacts:Record<string,number>={}
 for(const a of materials)if(IMPORT_TARGETS.includes(a.kind))artifacts[a.kind]=(artifacts[a.kind]??0)+1
 const mismatches:string[]=[]
 const grouped=snapshot.chapterVersion===2?importVolumeGroups(snapshot.chapters):[{name:undefined,start:0,end:snapshot.chapters.length}]
 if(grouped.length!==vols.length||vols.some((v,i)=>v.index!==i+1||v.title!==(grouped[i]?.name??'导入内容')||
  v.chapters.length!==grouped[i].end-grouped[i].start||v.chapters.some((c,k)=>c.index!==k+1)))mismatches.push('volumes')
 if(!record.record||saved?.id!==snapshot.id||saved.originalProse!==snapshot.originalProse||saved.workingProse!==snapshot.workingProse)mismatches.push('record')
 if(planning.chapters.length!==chapters.length||planning.chapters.some(c=>!chapter.has(c.id)))mismatches.push('planning')
 if(materials.some(a=>!IMPORT_TARGETS.includes(a.kind)))mismatches.push('unknown')
 // This acceptance run selects body only. The saved record reflects any final verification exclusions.
 for(const kind of ['character','scene','item','foreshadow','goldenFinger'] as const)if((artifacts[kind]??0)!==deposited[kind])mismatches.push(kind)
 if((artifacts.world??0)!==deposited.world+deposited.settings)mismatches.push('world')
 if((artifacts.trope??0)!==tropes.length||materials.filter(a=>a.kind==='trope'&&a.facts.tropeKind==='TEAR').length!==deposited.tear)mismatches.push('trope')
 if(Number(!!artifacts.style)!==deposited.style)mismatches.push('style')
 if(snapshot.wizardVersion===1&&references.length!==2*touches.length)mismatches.push('references')
 const events=ids(planning.events),cards=ids(narratives)
 // Long planning entries can have continuation rows. Require the main record for each artifact.
 if(materials.some(a=>a.kind==='worldline'&&!events.has('import-event-'+a.id)))mismatches.push('worldline')
 if(materials.some(a=>a.kind==='narrative'&&!cards.has('import-narrative-'+a.id+'-0')))mismatches.push('narrative')
 const duplicates=materials.length-ids(materials).size
 const valid=chapters.length===213&&expected.length===213&&matches===213&&independent===213&&escaped===213&&!duplicates&&!orphans&&!mismatches.length
 const narrativeAudit=auditNarratives(materials,snapshot.chapters,snapshot.workingUnits??snapshot.units,chapters.map(c=>c.id),narratives)
 const stored={valid,narrativeAudit,volumes:vols.length,chapters:chapters.length,matches,originals,escaped,independent,record:!!record.record,
  duplicates,orphans,artifacts,deposited,mismatches}
 const content=(type:string)=>settings.filter(s=>s.type===type).map(s=>fields(s.content).join('\n\n'))
 const groups={character:actors.map(c=>c.bio),personality:actors.map(c=>c.personality),scene:places.map(p=>p.description),item:items.map(i=>i.description),
  world:worlds.map(w=>w.description),settings:settings.filter(s=>s.worldId).map(s=>fields(s.content).join('\n\n')),
  theme:theme?.synopsis?[theme.synopsis]:[],style:content('STYLE'),goldenFinger:content('GOLD_FINGER'),trope:tropes.map(t=>t.content),
  foreshadow:clues.map(t=>t.content),outline:chapters.flatMap(c=>c.outline?[c.outline]:[]),
  worldline:planning.events.map(e=>e.fact),narrative:narratives.flatMap(c=>c.tellings.map(t=>t.intent))}
 // The identity audit is diagnostic. A deliberately skipped or reconciled candidate is not a failed save.
 const entities=auditVolumeEntities({
  candidates:Object.values(snapshot.wizard?.candidates??{}).flat(),tasks:snapshot.wizard?.tasks??[],
  materials:snapshot.artifacts,version:materials,native:{actors,places,items,worlds,settings},
 })
 return {stored,groups,entities}
}

export async function verifyVolumeStorage(root:string,target:string,snapshot:ImportSession,text:string,emit:Note){
 const works=new Workspaces(root,resolve('prisma/migrations'),await loadDatabaseSeed(resolve('prisma/empty-database.json')))
 const {stored,groups,entities}=await (async()=>{
  try{
   await works.initialize()
   const info=await stat(target,{bigint:true})
   const work=await works.open({path:target,device:String(info.dev),inode:String(info.ino)})
   return await works.run(work.id,()=>readStorage(work.novelId,snapshot,text))
  }catch{throw Error('storage inspection failed')}
  finally{await works.close()}
 })()
 emit('stored',stored)
 emit('entities',entities)
 if(snapshot.targets.length===1&&snapshot.targets[0]==='character'){
  const profiles=auditCharacterWriting(groups.character.map((bio,i)=>({bio,personality:groups.personality[i]})))
  emit('characters',profiles)
  if(!entities.nativeExact||!entities.funnelExact||!profiles.total||profiles.valid!==profiles.total)throw Error('character storage mismatch')
  if(profiles.rich!==profiles.total)throw Error('character formatting incomplete')
 }
 const metrics=await inspectMarkdown(groups)
 emit('markdown',{metrics,summary:markdownSummary(metrics)})
 if(!stored.valid)throw Error('storage mismatch')
}
