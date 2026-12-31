import {z} from 'zod'
import {prisma} from '../../src/lib/db'
import type {ImportParent} from '../shared/novel-import'

/** Independent from editable chapter history. Only ids, titles and source offsets, never prose. */
export const IMPORT_STRUCTURE_RECORD='NOVEL_IMPORT_STRUCTURE'
const heading=z.string().trim().min(1).max(300).refine(s=>s.isWellFormed()&&!/[\u0000-\u001f]/u.test(s))
const parent=z.object({title:heading,start:z.number().int().nonnegative().safe()}).strict()
const entry=z.object({
 id:z.string().min(1),index:z.number().int().positive(),title:heading,
 parents:z.array(parent).max(2).refine(p=>p.length<2||p[0].start<p[1].start),
}).strict()
const savedPaths=z.object({novelId:z.string(),volumes:z.array(entry).max(20000)}).strict()
export type SavedVolumePath=z.infer<typeof entry>
type Volume={id:string;index:number;title:string;chapters?:{title:string}[]}

export function readManuscriptPaths(novelId:string,snapshot:unknown){
 const parsed=savedPaths.safeParse(snapshot)
 if(!parsed.success||parsed.data.novelId!==novelId)return
 const paths=new Map<string,SavedVolumePath>()
 let previous=-1,outer:ImportParent|undefined
 for(const [i,v] of parsed.data.volumes.entries()){
  if(paths.has(v.id)||v.index!==i+1)return
  const nextOuter=v.parents.length===2?v.parents[0]:undefined
  if(nextOuter&&nextOuter.start===outer?.start){
   if(nextOuter.title!==outer.title)return
  }else if(nextOuter&&nextOuter.start<=previous)return
  const last=v.parents.at(-1)
  if(last&&last.start<=previous)return
  if(last)previous=last.start
  outer=nextOuter
  paths.set(v.id,v)
 }
 return paths
}

// Legacy import records have no volume ids. Require exact agreement with the
// selected, originally ungrouped chapter titles. Never infer from the name alone.
async function oldUngrouped(novelId:string,v:Volume){
 if(v.index!==1||v.title!=='导入内容')return false
 if(await prisma.volume.count({where:{novelId}})!==1)return false
 const rows=await prisma.$queryRaw<{tree:unknown;selection:unknown}[]>`
  SELECT snapshot #> '{wizard,structure}' AS tree, snapshot #> '{wizard,chapterSelection}' AS selection
  FROM "ContentVersion" WHERE "targetId"=${novelId} AND "targetType"='NOVEL_IMPORT' AND "version"=1 LIMIT 1`
 const {tree,selection}=rows[0]??{}
 if(!Array.isArray(tree)||!Array.isArray(selection)||!selection.length||selection.length>20000)return false
 const chapters=v.chapters??await prisma.chapter.findMany({where:{volumeId:v.id},orderBy:{index:'asc'},select:{title:true}})
 return chapters.length===selection.length&&selection.every((pos,i)=>Number.isSafeInteger(pos)&&pos>=0&&
  (!i||selection[i-1]<pos)&&tree[pos]?.volume===undefined&&tree[pos]?.title===chapters[i].title)
}

/** A missing or edited storage node retains normal controls and its current title. */
export async function withManuscriptPaths<V extends Volume>(novelId:string,volumes:V[]):Promise<(V&{parents?:ImportParent[]})[]>{
 if(!volumes.length)return volumes
 const saved=await prisma.contentVersion.findFirst({where:{targetType:IMPORT_STRUCTURE_RECORD,targetId:novelId,version:1},select:{snapshot:true}})
 if(!saved){
  if(volumes.length===1&&await oldUngrouped(novelId,volumes[0]))return [{...volumes[0],parents:[]}]
  return volumes
 }
 const paths=readManuscriptPaths(novelId,saved.snapshot)
 if(!paths)return volumes
 return volumes.map(v=>{
  const row=paths.get(v.id)
  return row&&row.index===v.index&&row.title===v.title?{...v,parents:row.parents}:v
 })
}
