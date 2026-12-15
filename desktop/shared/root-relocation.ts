import type {AppPrompt,PromptBridge} from './prompt'
export type RootRelocationPhase='checking'|'unavailable'|'picking'|'confirming'|'writing'|'cancelled'|'complete'|'blocked'|'reset-confirm'|'resetting'|'reset-failed'
export type RootRelocationNotice='root-unavailable'|'pointer-invalid'|'history-needs-recovery'|'target-not-original'|'target-invalid'|'confirmation-failed'|'write-unconfirmed'|'operation-failed'|'owner-expired'|'reset-complete'|'reset-failed'|null
/** Fixed whitelist of native actions the restricted relocation renderer may request. */
export const ROOT_RELOCATION_MENU_ACTIONS=['undo','redo','cut','copy','paste','selectAll','resetZoom','zoomIn','zoomOut','toggleFullscreen','minimize','close','about'] as const
export type RootRelocationMenuAction=typeof ROOT_RELOCATION_MENU_ACTIONS[number]
export type RootRelocationMenuItem={separator:true}|{separator?:false;key?:string;label:string;action?:RootRelocationMenuAction;disabled?:boolean}
export interface RootRelocationMenuGroup{label:string;items:RootRelocationMenuItem[]}
/** Shared menu tree for the Windows-fixed self-drawn relocation menu; each entry matches the native template. */
export const ROOT_RELOCATION_MENUS:RootRelocationMenuGroup[]=[
 {label:'文件',items:[{key:'file.new',label:'新建作品',disabled:true},{key:'file.quit',label:'退出玄印',action:'close'}]},
 {label:'编辑',items:[{key:'edit.undo',label:'撤销',action:'undo'},{key:'edit.redo',label:'重做',action:'redo'},{separator:true},{key:'edit.cut',label:'剪切',action:'cut'},{key:'edit.copy',label:'复制',action:'copy'},{key:'edit.paste',label:'粘贴',action:'paste'},{key:'edit.selectAll',label:'全选',action:'selectAll'}]},
 {label:'视图',items:[{key:'view.resetZoom',label:'实际大小',action:'resetZoom'},{key:'view.zoomIn',label:'放大',action:'zoomIn'},{key:'view.zoomOut',label:'缩小',action:'zoomOut'},{separator:true},{key:'view.toggleFullscreen',label:'进入全屏',action:'toggleFullscreen'}]},
 {label:'窗口',items:[{key:'window.minimize',label:'最小化',action:'minimize'},{key:'window.close',label:'关闭窗口',action:'close'}]},
 {label:'帮助',items:[{key:'help.about',label:'关于玄印写作',action:'about'},{key:'help.docs',label:'帮助文档',disabled:true}]},
]
/** Read-only display state: no grant, receipt capabilities, Key or renderer path input. */
export interface RootRelocationState{version:1;revision:number;phase:RootRelocationPhase;theme:'paper'|'ink';platform?:'darwin'|'win32'|'linux';sourcePath:string|null;targetPath:string|null;notice:RootRelocationNotice;unreadResultCount:number|null;canChoose:boolean;canCancel:boolean;canRestart:boolean;canReset:boolean;defaultPath:string|null}
export type RootRelocationCommand='choose'|'cancel'|'restart'|'quit'|'reset'|'reset-confirm'|'reset-back'
export interface RootRelocationBridge extends PromptBridge{state():Promise<RootRelocationState>;subscribe(listener:(state:RootRelocationState)=>void):()=>void;command(command:RootRelocationCommand):Promise<void>;menuAction(action:RootRelocationMenuAction):Promise<void>;subscribePrompts(listener:(prompts:AppPrompt[])=>void):()=>void}
