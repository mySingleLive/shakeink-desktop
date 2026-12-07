import type {Prisma} from '@/generated/prisma/client'
import {prisma} from '@/lib/db'
import {ContentError} from '@/lib/content-errors'
import {NoModelAvailableError} from '@/lib/ai/errors'
import {longTaskQueue} from '@/lib/long-task'
import {generateImageBuffer,resolveImageModel,runBackgroundImage} from '@/lib/ai/image'
import {generateCharacterImage} from '@/lib/services/character-image'
import {generateItemImage} from '@/lib/services/item-image'
import {generateSceneImage,sceneImagePrompt} from '@/lib/services/scene-image'
import {getDatabaseContext,LOCAL_AUTHOR_ID} from './context'
import {resolveLocalModel} from './models'
import type {WizardImageKind} from '../shared/novel-import-wizard'
import {IMPORT_IMAGE_QUEUE_KEY,OWNERS,queueSchema,type ImportImageQueue,type ImportImageOwner,type ImportImageStatus,type ImportImageRunResult} from './import-image-queue-store'
export * from './import-image-queue-store'

function parse(value:unknown):ImportImageQueue{const parsed=queueSchema.safeParse(value);if(!parsed.success)throw new ContentError('IMPORT_IMAGES_INVALID','后台图片清单无效',409);return parsed.data}
async function load(){const row=await prisma.systemConfig.findUnique({where:{key:IMPORT_IMAGE_QUEUE_KEY}});return row?parse(row.value):null}
const finished=(q:ImportImageQueue)=>!q.jobs.length
/** Read-modify-write in one transaction, so a pause or stop written meanwhile is kept. A finished list is removed. */
async function update(change:(q:ImportImageQueue)=>void){
 return prisma.$transaction(async tx=>{
  const row=await tx.systemConfig.findUnique({where:{key:IMPORT_IMAGE_QUEUE_KEY}});if(!row)return null
  const q=parse(row.value);change(q);const next=parse(q)
  if(finished(next))await tx.systemConfig.delete({where:{key:IMPORT_IMAGE_QUEUE_KEY}})
  else await tx.systemConfig.update({where:{key:IMPORT_IMAGE_QUEUE_KEY},data:{value:next as unknown as Prisma.InputJsonValue}})
  return next
 })
}
const removeJob=(q:ImportImageQueue,id:string,outcome:'done'|'skipped')=>{const before=q.jobs.length;q.jobs=q.jobs.filter(j=>j.id!==id);if(q.jobs.length<before)q[outcome]++}

async function currentImageModel(){try{return await resolveLocalModel(LOCAL_AUTHOR_ID,'image',undefined,'selection')}catch{return null}}
async function entityName(job:{owner:ImportImageOwner;entityId:string}){
 const row=job.owner==='character'?await prisma.character.findUnique({where:{id:job.entityId},select:{name:true}}):job.owner==='item'?await prisma.item.findUnique({where:{id:job.entityId},select:{name:true}}):await prisma.scene.findUnique({where:{id:job.entityId},select:{name:true}})
 return row?.name??'已删除的条目'
}
async function status(q:ImportImageQueue|null):Promise<ImportImageStatus>{
 if(!q)return {state:'none',total:0,done:0,skipped:0,failed:0,pending:0,failures:[]}
 const failedJobs=q.jobs.filter(j=>j.state==='failed'),pending=q.jobs.length-failedJobs.length
 const failures=await Promise.all(failedJobs.slice(0,20).map(async j=>({name:await entityName(j),kind:j.kind,error:j.error??'图片生成失败'})))
 const model=q.models[q.jobs.find(j=>j.state==='pending')?.owner??q.jobs[0]?.owner??'character']
 return {state:q.paused&&pending?'paused':pending?'active':'finished',total:q.total,done:q.done,skipped:q.skipped,failed:failedJobs.length,pending,
  ...(q.paused?{paused:q.paused}:{}),...(model?{modelName:model.name}:{}),...(q.paused==='model'?{currentModelName:(await currentImageModel())?.name??null}:{}),failures}
}
export async function readImportImageStatus(){return status(await load())}

/** Why a job is skipped without a model call: the entity is gone, already has this image, or has no look to draw. */
async function skipReason(novelId:string,job:ImportImageQueue['jobs'][number]){
 if(job.owner==='character'){const c=await prisma.character.findUnique({where:{id:job.entityId},select:{novelId:true,appearance:true,clothing:true,avatarUrl:true,portraitUrl:true}});if(!c||c.novelId!==novelId)return 'missing';if(job.kind==='avatar'?c.avatarUrl:c.portraitUrl)return 'exists';if(!c.appearance.trim()&&!c.clothing.trim())return 'no-look';return null}
 if(job.owner==='item'){const i=await prisma.item.findUnique({where:{id:job.entityId},select:{novelId:true,appearance:true,description:true,iconUrl:true}});if(!i||i.novelId!==novelId)return 'missing';if(i.iconUrl)return 'exists';if(!i.appearance.trim()&&!i.description.trim())return 'no-look';return null}
 const s=await prisma.scene.findUnique({where:{id:job.entityId},select:{novelId:true,exteriorDescription:true,interiorDescription:true,exteriorImageUrl:true,interiorImageUrl:true}})
 if(!s||s.novelId!==novelId)return 'missing';if(job.kind==='exterior'?s.exteriorImageUrl:s.interiorImageUrl)return 'exists'
 if(!(job.kind==='exterior'?s.exteriorDescription:s.interiorDescription).trim())return 'no-look';return null
}
/** Runs one attempt. Returns the model-call error itself when a service wraps it (scene-image.ts wraps every
 * failure in IMAGE_GENERATION_FAILED), so stop and authorization errors keep their meaning. */
async function generate(novelId:string,queueId:string,job:ImportImageQueue['jobs'][number],modelId:string,seq:number){
 if(job.kind==='avatar'||job.kind==='portrait')return void await generateCharacterImage({novelId,characterId:job.entityId,kind:job.kind,modelId})
 if(job.kind==='icon')return void await generateItemImage({novelId,itemId:job.entityId,modelId})
 const scope={novelId,userId:LOCAL_AUTHOR_ID};let cause:unknown
 // Every attempt has a new operation id (`seq` only grows): a claim for an id is final (scene-image.ts generateSceneImage).
 try{
  const result=await generateSceneImage({...scope,sceneId:job.entityId,kind:job.kind,prompt:await sceneImagePrompt(scope,job.entityId,job.kind),modelId,operationId:`import-image-${queueId.slice(0,8)}-${job.id}-${seq}`},async(prompt,id)=>{try{return await generateImageBuffer(await resolveImageModel(id),prompt)}catch(error){cause=error;throw error}})
  if(!result||(result as {pending?:boolean}).pending)throw Error('图片生成未完成，可在对应面板重新生成')
 }catch(error){throw cause??error}
}
const MODEL_CODES=new Set(['MODEL_NOT_CONFIGURED','MODEL_NOT_SELECTED','MODEL_NOT_FOUND','MODEL_DISABLED','MODEL_KEY_MISSING','MODEL_UNAVAILABLE','MODEL_KIND_MISMATCH','AUTHORIZATION_REVOKED'])
const STOP_CODES=new Set(['MODEL_SERVICE_CLOSING','IMAGE_CANCELLED','AbortError'])
const codeOf=(error:unknown)=>error instanceof ContentError?error.code:error instanceof Error?(error.name==='AbortError'?'AbortError':error.message):''
function failureText(error:unknown){
 const message=error instanceof Error?error.message:''
 return (/^[一-龥]/u.test(message)?message:'图片生成失败，可在对应面板重新生成').slice(0,200)
}

const running=new Map<string,AbortController>()
/** Generates at most one image. The caller schedules the next one; nothing runs while other AI work is active. */
export async function runNextImportImage(novelId:string,outer?:AbortSignal):Promise<{result:ImportImageRunResult;status:ImportImageStatus}>{
 const workspace=getDatabaseContext().workspaceId
 if(running.has(workspace))return {result:'busy',status:await readImportImageStatus()}
 const controller=new AbortController();running.set(workspace,controller)
 // The main process bounds each image call (180 s); waiting behind foreground tasks is not a failure.
 const signal=outer?AbortSignal.any([controller.signal,outer]):controller.signal
 try{
  const q=await load()
  if(!q)return {result:'idle',status:await status(null)}
  const job=q.jobs.find(j=>j.state==='pending')
  if(q.paused||!job)return {result:q.paused&&job?'paused':'idle',status:await status(q)}
  if(longTaskQueue.active>0||longTaskQueue.waiting>0)return {result:'busy',status:await status(q)}
  const recorded=q.models[job.owner]!
  let current:Awaited<ReturnType<typeof resolveLocalModel>>|null=null
  try{current=await resolveLocalModel(LOCAL_AUTHOR_ID,'image',recorded.id,'selection')}catch{current=null}
  if(!current||current.id!==recorded.id||current.authRevision!==recorded.authRevision){const next=await update(x=>{x.paused='model'});return {result:'paused',status:await status(next)}}
  if(await skipReason(novelId,job)){const next=await update(x=>removeJob(x,job.id,'skipped'));return {result:'skipped',status:await status(next)}}
  let seq=0,yielded=false
  await update(x=>{const j=x.jobs.find(j=>j.id===job.id);if(j){j.seq=(j.seq??0)+1;seq=j.seq}})
  if(!seq)return {result:'idle',status:await readImportImageStatus()}
  try{
   await runBackgroundImage({signal,yieldSlot:()=>{yielded=true;controller.abort()}},()=>generate(novelId,q.id??q.createdAt.replace(/\D/gu,'').slice(-8),job,recorded.id,seq))
   const next=await update(x=>removeJob(x,job.id,'done'))
   // The list was removed meanwhile (不再生成): report it as gone, not as finished.
   return {result:'done',status:await status(next)}
  }catch(error){
   const code=codeOf(error)
   // Paused, closed, or gave the slot to a foreground task: the job stays pending and no attempt is counted.
   if(controller.signal.aborted||outer?.aborted||STOP_CODES.has(code))return {result:yielded?'busy':'stopped',status:await readImportImageStatus()}
   if(MODEL_CODES.has(code)||error instanceof NoModelAvailableError){const next=await update(x=>{x.paused='model'});return {result:'paused',status:await status(next)}}
   const next=await update(x=>{const j=x.jobs.find(j=>j.id===job.id);if(!j)return;j.attempts++;if(j.attempts>=2){j.state='failed';j.error=failureText(error)}})
   return {result:'failed',status:await status(next)}
  }
 }finally{running.delete(workspace)}
}

export type ImportImageControl={action:'pause'}|{action:'resume';useCurrentModel?:boolean}|{action:'retry'}|{action:'dismiss'}
export async function controlImportImages(input:ImportImageControl):Promise<ImportImageStatus>{
 const workspace=getDatabaseContext().workspaceId
 if(input.action==='pause'){const next=await update(q=>{q.paused='user'});running.get(workspace)?.abort();return status(next)}
 if(input.action==='dismiss'){await prisma.systemConfig.deleteMany({where:{key:IMPORT_IMAGE_QUEUE_KEY}});running.get(workspace)?.abort();return status(null)}
 if(input.action==='retry')return status(await update(q=>{for(const j of q.jobs)if(j.state==='failed'){j.state='pending';j.attempts=0;delete j.error}}))
 const q=await load();if(!q)return status(null)
 if(q.paused==='model'){
  // A changed or removed model is replaced only on the author's explicit choice of the current one.
  if(!input.useCurrentModel)throw new ContentError('IMPORT_IMAGES_MODEL_CHANGED','图像模型配置已变化，请确认使用当前图像模型继续',409)
  const model=await currentImageModel();if(!model)throw new ContentError('MODEL_NOT_CONFIGURED','尚未配置图像模型，请前往设置添加模型',428)
  return status(await update(x=>{for(const owner of OWNERS)if(x.models[owner])x.models[owner]={id:model.id,name:model.name,authRevision:model.authRevision};delete x.paused}))
 }
 return status(await update(x=>{delete x.paused}))
}
