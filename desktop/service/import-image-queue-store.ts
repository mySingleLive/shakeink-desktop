import {z} from 'zod'
import {randomUUID} from 'node:crypto'
import type {Prisma} from '../../src/generated/prisma/client'
import {WIZARD_IMAGE_KINDS,WIZARD_IMAGE_OWNER,WIZARD_LIMITS,type WizardImageKind} from '../shared/novel-import-wizard'

/** docs/617: images chosen in the import wizard are generated after the work is saved, one at a time, when the
 * service has no other AI task. The list lives in the work database and shrinks as images are made. */
export const IMPORT_IMAGE_QUEUE_KEY='desktop:import-images'
export type ImportImageOwner='character'|'scene'|'item'
export interface ImportImageModel {id:string;name:string;authRevision:number}
export interface ImportImageJobInput {owner:ImportImageOwner;entityId:string;kind:WizardImageKind}

export const OWNERS=['character','scene','item'] as const
const count=z.number().int().nonnegative().max(1_000_000)
const modelSchema=z.object({id:z.string().min(1).max(200),name:z.string().max(300),authRevision:z.number().int().nonnegative()}).strict()
const jobSchema=z.object({id:z.string().regex(/^j-[0-9a-z]{1,12}$/u),owner:z.enum(OWNERS),entityId:z.string().min(1).max(200),kind:z.enum(WIZARD_IMAGE_KINDS),state:z.enum(['pending','failed']),attempts:z.number().int().min(0).max(100),seq:z.number().int().min(0).max(1_000_000).optional(),error:z.string().max(200).optional()}).strict()
const skipReasons=z.object({missing:count,exists:count,'no-look':count}).strict()
export type ImportImageSkipReason=keyof z.infer<typeof skipReasons>
export const queueSchema=z.object({version:z.literal(1),id:z.string().regex(/^[0-9a-f-]{36}$/u).optional(),createdAt:z.string().max(40),total:count,done:count,skipped:count,skipReasons:skipReasons.optional(),allowContext:z.array(z.enum(OWNERS)).max(OWNERS.length).refine(all=>new Set(all).size===all.length).optional(),paused:z.enum(['user','model']).optional(),
 models:z.object({character:modelSchema.optional(),scene:modelSchema.optional(),item:modelSchema.optional()}).strict(),jobs:z.array(jobSchema).max(WIZARD_LIMITS.candidates*5)}).strict()
 .refine(q=>q.jobs.every(j=>WIZARD_IMAGE_OWNER[j.kind]===j.owner&&!!q.models[j.owner])&&new Set(q.jobs.map(j=>j.id)).size===q.jobs.length&&q.done+q.skipped+q.jobs.length<=q.total,'后台图片清单无效')
export type ImportImageQueue=z.infer<typeof queueSchema>

export interface ImportImageStatus {
 state:'none'|'active'|'paused'|'finished'
 total:number;done:number;skipped:number;failed:number;pending:number
 skipReasons?:z.infer<typeof skipReasons>
 paused?:'user'|'model';modelName?:string;currentModelName?:string|null
 failures:{name:string;kind:WizardImageKind;error:string}[]
}
export type ImportImageRunResult='done'|'skipped'|'failed'|'busy'|'paused'|'idle'|'stopped'

/** Builds the stored list inside the publish transaction. Nothing is written when there is no job. */
export async function createImportImageQueue(tx:Prisma.TransactionClient,input:{models:Partial<Record<ImportImageOwner,ImportImageModel>>;jobs:ImportImageJobInput[];contextGrants?:Partial<Record<ImportImageOwner,{allowContext?:true}>>}){
 if(!input.jobs.length)return
 // An old draft may be resumed midway. Confirmation of a later roster
 // cannot broaden the data sent for a roster confirmed before this update.
 const allowContext=OWNERS.filter(owner=>input.models[owner]&&input.contextGrants?.[owner]?.allowContext===true)
 const value:ImportImageQueue={version:1,id:randomUUID(),createdAt:new Date().toISOString(),total:input.jobs.length,done:0,skipped:0,...(allowContext.length?{allowContext}:{}),models:structuredClone(input.models),jobs:input.jobs.map((j,i)=>({id:'j-'+i.toString(36),owner:j.owner,entityId:j.entityId,kind:j.kind,state:'pending',attempts:0}))}
 const parsed=queueSchema.safeParse(value);if(!parsed.success)throw Error('后台图片清单无效')
 await tx.systemConfig.create({data:{key:IMPORT_IMAGE_QUEUE_KEY,value:parsed.data as unknown as Prisma.InputJsonValue}})
}

