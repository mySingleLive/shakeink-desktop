import {z} from 'zod'
export const textContextCommands=[
 {id:'text.quote',label:'引用到对话'},{id:'text.undo',label:'撤销'},{id:'text.redo',label:'重做'},
 {id:'text.cut',label:'剪切'},{id:'text.copy',label:'复制'},{id:'text.paste',label:'粘贴'},
 {id:'text.pastePlain',label:'粘贴为纯文本'},{id:'text.delete',label:'删除'},{id:'text.selectAll',label:'全选'},
] as const
export const textContextCommandIds=[...textContextCommands.map(row=>row.id),'editor.context'] as const
export type TextContextCommand=typeof textContextCommandIds[number]
export const textContextCapabilitiesSchema=z.object({
 'text.quote':z.boolean(),'text.undo':z.boolean(),'text.redo':z.boolean(),
 'text.cut':z.boolean(),'text.copy':z.boolean(),'text.paste':z.boolean(),'text.pastePlain':z.boolean(),
 'text.delete':z.boolean(),'text.selectAll':z.boolean(),'editor.context':z.boolean(),
}).strict()
export const textContextEditorActionSchema=z.object({id:z.string().max(120),label:z.string().max(120)}).strict()
export const textContextRequestSchema=z.object({
 requestId:z.uuid(),kind:z.enum(['preview','input','editor']),commands:textContextCapabilitiesSchema,
 position:z.object({x:z.number().min(0).max(100000),y:z.number().min(0).max(100000)}).strict(),
 /** 编辑器操作子菜单的白名单动作（docs/644 §4.3） */
 editorActions:z.array(textContextEditorActionSchema).max(64).optional(),
 /** 各命令的主绑定文本（只显示，不注册加速键） */
 shortcuts:z.record(z.string(),z.string().max(160)).optional(),
}).strict()
/** 合法形态只有两种：command 非空且无 action；或 command 为 null 且 action 非空。 */
export const textContextResultSchema=z.object({
 requestId:z.uuid(),command:z.enum(textContextCommandIds).nullable(),
 action:z.string().max(120).nullable().optional(),
}).strict().refine(value=>(value.command!==null)!==(typeof value.action==='string'&&value.action.length>0),{message:'文本菜单结果必须且只能包含 command 或 action'})
export type TextContextRequest=z.infer<typeof textContextRequestSchema>
export type TextContextResult=z.infer<typeof textContextResultSchema>
export type TextContextCapabilities=z.infer<typeof textContextCapabilitiesSchema>
export type TextContextEditorAction=z.infer<typeof textContextEditorActionSchema>
export function emptyTextContextCapabilities():TextContextCapabilities{return Object.fromEntries(textContextCommandIds.map(id=>[id,false])) as TextContextCapabilities}
