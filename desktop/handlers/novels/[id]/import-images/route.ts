import {NextResponse} from 'next/server'
import {z} from 'zod'
import {getOwnedNovel} from '../lib'
import {controlImportImages,readImportImageStatus,runNextImportImage} from '../../../../service/import-image-queue'
import {ContentError} from '@/lib/content-errors'

/** docs/617: background images queued by an import. GET reads progress; POST runs one image or changes the queue. */
const body=z.discriminatedUnion('action',[
 z.object({action:z.literal('run')}).strict(),
 z.object({action:z.literal('pause')}).strict(),
 z.object({action:z.literal('resume'),useCurrentModel:z.literal(true).optional()}).strict(),
 z.object({action:z.literal('retry')}).strict(),
 z.object({action:z.literal('dismiss')}).strict(),
])
const failed=(error:unknown)=>error instanceof ContentError?NextResponse.json({error:error.message,code:error.code},{status:error.status}):NextResponse.json({error:'后台图片读取失败，请重试'},{status:500})
export async function GET(_request:Request,ctx:{params:Promise<{id:string}>}){
 const {id}=await ctx.params,result=await getOwnedNovel(id);if('error' in result)return result.error
 try{return NextResponse.json(await readImportImageStatus())}catch(error){return failed(error)}
}
export async function POST(request:Request,ctx:{params:Promise<{id:string}>}){
 const {id}=await ctx.params,result=await getOwnedNovel(id);if('error' in result)return result.error
 const parsed=body.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:'参数不合法'},{status:400})
 try{
  if(parsed.data.action==='run')return NextResponse.json(await runNextImportImage(id,request.signal))
  return NextResponse.json({status:await controlImportImages(parsed.data)})
 }catch(error){return failed(error)}
}
