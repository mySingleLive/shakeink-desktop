import {app,BaseWindow,BrowserWindow,ImageView,dialog,ipcMain,Menu,nativeImage,nativeTheme,screen,session,type IpcMainInvokeEvent,type MenuItemConstructorOptions} from 'electron'
import {randomUUID} from 'node:crypto'
import {lstatSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {RootRelocationController} from './root-relocation-controller'
import {rootRelocationPreflight,type RootRelocationPreflight} from './root-relocation-preflight'
import {executeStartupReset} from './startup-recovery'
import {prepareSessionDirectory} from './session-directory'
import {guardProtocolHandler} from './protocol-guard'
import {createLoadRecovery} from './window-load-recovery'
import {attachWindowLoadRecovery,askLoadFailure,createWindowDiagnosticsFor,createTestFailureHooks,testLoadFailureChoice} from './window-load-wiring'
import {staticUiResponse} from './static-ui'
import type {RootRelocationCommand,RootRelocationNotice} from '../shared/root-relocation'
import type {BrandFamily} from '../shared/brand-names'
import {nativeWindowAppearance,syncNativeThemeSource} from './window-appearance'
import {installWindowsCloseAccent} from './native-close-accent'
import {RendererPrompts} from './renderer-prompts'
import {promptReplySchema} from '../shared/prompt'

export interface StartupRecoveryWindowInput{recoveryRoot:string;home:string;isolatedRoot:string|null;family:BrandFamily}

/** Separate first-turn entry: never imports/constructs the service worker, model
 * vault or workbench bridge. Caller already holds the stable instance lock. */
async function openRestrictedWindow(bootstrap:string,entry:{mode:'lost'|'blocked';notice:RootRelocationNotice;sourcePath:string|null;recovery?:StartupRecoveryWindowInput}):Promise<void>{
 const assertLock=()=>{if(!app.hasSingleInstanceLock())throw Error('LOCK_REQUIRED')}
 assertLock()
 const before=lstatSync(bootstrap,{bigint:true})
 if(!before.isDirectory()||before.isSymbolicLink()||realpathSync(bootstrap)!==bootstrap)throw Error('BOOTSTRAP_UNSAFE')
 const identity={path:bootstrap,device:String(before.dev),inode:String(before.ino)}
 const profile=prepareSessionDirectory(bootstrap)
 app.setPath('sessionData',profile)
 let current:BrowserWindow|null=null,exiting=false,closeFlight:Promise<void>|null=null,ownerAlive=true,loaded=false
 const assertCold=()=>{
  assertLock()
  if(app.getPath('sessionData')!==profile)throw Error('SOURCE_NOT_CLOSED')
  for(const window of BrowserWindow.getAllWindows())if(!window.isDestroyed()&&(window!==current||window.webContents.session.storagePath!==null))throw Error('SOURCE_NOT_CLOSED')
 }
 await app.whenReady()
 assertCold()
 const isolated=session.fromPartition('shakeink-root-relocation',{cache:false})
 if(isolated.storagePath!==null)throw Error('RELOCATION_SESSION_NOT_ISOLATED')
 isolated.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false))
 isolated.setPermissionCheckHandler(()=>false)
 isolated.webRequest.onBeforeRequest((details,callback)=>{
  let allowed=false;try{allowed=['shakeink:','data:','blob:','devtools:'].includes(new URL(details.url).protocol)}catch{}
  callback({cancel:!allowed})
 })
 const diagnostics=createWindowDiagnosticsFor(process.env.SHAKEINK_TEST_ROOT??null)
 const recordDiagnostic=(event:string,failure?:{role?:string;kind?:string;code?:number;description?:string;pathShape?:string;reason?:string;exitCode?:number})=>{try{void diagnostics.record({event,...(failure??{})})}catch{}}
 const testFailureHooks=createTestFailureHooks()
 const guardedRelocation=guardProtocolHandler(request=>staticUiResponse(request,join(app.getAppPath(),'out')),(error,shape)=>recordDiagnostic('handler-error',{role:'relocation',kind:'handler-error',description:'PROTOCOL_HANDLER_ERROR',pathShape:shape}))
 const guardedFailureRelocation=guardProtocolHandler(()=>{throw new Error('SHAKEINK_TEST_WINDOW_LOAD_FAILURE')},(error,shape)=>recordDiagnostic('handler-error',{role:'relocation',kind:'handler-error',description:'PROTOCOL_HANDLER_ERROR',pathShape:shape}))
 isolated.protocol.handle('shakeink',request=>{if(testFailureHooks.outer(request.url))throw new Error('SHAKEINK_TEST_WINDOW_LOAD_FAILURE');if(testFailureHooks.inner(request.url))return guardedFailureRelocation(request);return guardedRelocation(request)})
 const theme=nativeTheme.shouldUseDarkColors?'ink':'paper'
 syncNativeThemeSource(nativeTheme,theme)
 const nativeAppearance=nativeWindowAppearance(theme,nativeTheme.shouldUseDarkColors)
 const platform=process.platform==='win32'?'win32':process.platform==='darwin'?'darwin':'linux'
 // The constructor title is only a pre-show placeholder: the controller
 // subscription re-titles the still-hidden window before ready-to-show.
 current=new BrowserWindow({width:680,height:540,minWidth:360,minHeight:440,show:false,title:'定位原数据目录 · 玄印写作',backgroundColor:nativeAppearance.backgroundColor,...(process.platform==='linux'?{}:{titleBarStyle:'hidden',trafficLightPosition:{x:14,y:14}}),...(process.platform==='win32'?{titleBarOverlay:nativeAppearance.titleBarOverlay}:{}),webPreferences:{session:isolated,preload:join(__dirname,'../preload/root-relocation.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true}})
 const owned=current,owner=randomUUID(),contentsId=owned.webContents.id
 // Confirmations render in this window's React screen, not as native message boxes.
 const prompts=new RendererPrompts(list=>{if(!ownerAlive||owned.isDestroyed()||owned.webContents.isCrashed())return false;owned.webContents.send('desktop:relocation-prompt-event',list);return true})
 if(process.platform==='win32')installWindowsCloseAccent(owned,{BaseWindow,ImageView,nativeImage,screen},nativeAppearance.titleBarOverlay.symbolColor)
 const assertOwner=(nonce:string)=>{assertCold();if(nonce!==owner||!ownerAlive||current!==owned||owned.isDestroyed()||owned.webContents.id!==contentsId)throw Error('OWNER_EXPIRED')}
 const controller=new RootRelocationController({bootstrap:identity,mode:entry.mode,theme,sourcePath:entry.sourcePath,notice:entry.notice??undefined,...(entry.recovery?{defaultPath:entry.recovery.recoveryRoot,wipe:async()=>{
  const recovery=entry.recovery!
  assertLock()
  await executeStartupReset({bootstrap,recoveryRoot:recovery.recoveryRoot},{home:recovery.home,isolatedRoot:recovery.isolatedRoot,family:recovery.family},{assertLock})
 }}:{}) ,assertStableLock:assertLock,assertCold,assertOwner,
  chooseDirectory:async nonce=>{
   assertOwner(nonce)
   const result=await dialog.showOpenDialog(owned,{title:'定位原数据目录',buttonLabel:'选择原目录',properties:['openDirectory']})
   assertOwner(nonce)
   if(result.canceled)return null
   if(!Array.isArray(result.filePaths)||result.filePaths.length!==1||typeof result.filePaths[0]!=='string')throw Error('NATIVE_DIRECTORY_INVALID')
   return result.filePaths[0]
  },
  confirm:async preview=>{
   assertOwner(owner)
   const result=await prompts.ask({tone:'question',title:'确认原数据目录',message:'使用找到的原数据目录并重新打开应用？',detail:`原目录：${preview.source.root.path}\n所选目录：${preview.target.path}\n\n仅接受同一原物理目录，不会复制、清理或恢复副本。\n保留 ${preview.unreadMigrationResults} 条未读迁移结果，重新打开后仍需明确确认。`,buttons:[{value:'cancel',label:'取消',variant:'outline'},{value:'use',label:'使用原目录并重新打开',variant:'default'}],defaultValue:'cancel',cancelValue:'cancel'})
   assertOwner(owner)
   if(result!=='use'&&result!=='cancel')throw Error('INVALID_CONFIRMATION')
   return result==='use'
  },
  restart:async()=>{assertOwner(owner);exiting=true;app.relaunch();app.quit()},
  quit:async()=>{assertCold();exiting=true;app.quit()},
 })
 const title=()=>{const state=controller.state();return state.phase.startsWith('reset')||state.phase==='blocked'&&state.notice!=='history-needs-recovery'||state.notice==='reset-complete'?'数据目录恢复 · 玄印写作':'定位原数据目录 · 玄印写作'}
 const trusted=(event:IpcMainInvokeEvent)=>{
  if(!ownerAlive||current!==owned||owned.isDestroyed()||event.sender!==owned.webContents||event.senderFrame!==owned.webContents.mainFrame||event.senderFrame.url!=='shakeink://app/')throw Error('UNTRUSTED_RELOCATION_REQUEST')
 }
 const state=()=>({...controller.state(),platform})
 let popup:ReturnType<typeof Menu.buildFromTemplate>|null=null
 ipcMain.handle('desktop:relocation-state',event=>{trusted(event);return state()})
 ipcMain.handle('desktop:relocation-prompts',event=>{trusted(event);return prompts.list()})
 ipcMain.handle('desktop:relocation-prompt-reply',(event,input:unknown)=>{trusted(event);const reply=promptReplySchema.parse(input);return prompts.reply(reply.id,reply.value)})
 ipcMain.handle('desktop:relocation-command',async(event,input:unknown)=>{
  trusted(event)
  if(typeof input!=='string'||!['choose','cancel','restart','quit','menu','reset','reset-confirm','reset-back'].includes(input))throw Error('INVALID_RELOCATION_COMMAND')
  const action=input as RootRelocationCommand
  if(action==='menu'){assertOwner(owner);if(platform!=='win32'||!popup||exiting)throw Error('INVALID_RELOCATION_COMMAND');popup.popup({window:owned});return}
  try{if(action==='choose')await controller.choose(owner);else if(action==='cancel')await controller.cancel(owner);else if(action==='restart')await controller.restart(owner);else if(action==='reset')await controller.reset(owner);else if(action==='reset-confirm')await controller.resetConfirm(owner);else if(action==='reset-back')await controller.resetBack(owner);else await controller.quit(owner)}
  catch{throw Error('RELOCATION_COMMAND_NOT_COMPLETED')}
 })
 const close=()=>{
  if(closeFlight||exiting)return
  const flight=Promise.resolve().then(()=>controller.quit(owner)).catch(()=>{}).finally(()=>{if(closeFlight===flight)closeFlight=null})
  closeFlight=flight
 }
 owned.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 owned.webContents.on('will-navigate',event=>event.preventDefault())
 owned.webContents.on('will-attach-webview',event=>event.preventDefault())
 // A new document/render process cannot inherit the original native attempt.
 owned.webContents.on('did-start-navigation',(details,_url,isInPlace,isMainFrame)=>{
  // Electron44 typings expose isSameDocument; installed native44 still also
  // supplies legacy isInPlace (including hydration replaceState). An explicit
  // new details value takes precedence; only strict true retains authority.
  const sameDocument=details.isSameDocument??isInPlace,mainFrame=details.isMainFrame??isMainFrame
  if(loaded&&mainFrame!==false&&sameDocument!==true){ownerAlive=false;prompts.cancelAll({force:true});close()}
 })
 owned.webContents.on('render-process-gone',()=>{ownerAlive=false;prompts.cancelAll({force:true});close()})
 // docs/623：辅助窗口不自动重载（其控制器把新文档视为属主失效并关闭）；只记录 + 原生对话框
 const recovery=createLoadRecovery({role:'relocation',ask:()=>askLoadFailure('relocation',owned,testLoadFailureChoice()),reopen:()=>{},quit:()=>{close()},record:recordDiagnostic,shouldSkip:()=>exiting||closeFlight!==null})
 attachWindowLoadRecovery(owned,recovery)
 owned.on('close',event=>{if(!exiting){event.preventDefault();close()}})
 const unsubscribe=controller.subscribe(()=>{if(ownerAlive&&!owned.isDestroyed()){owned.setTitle(title());owned.webContents.send('desktop:relocation-event',state())}})
 owned.on('closed',()=>{ownerAlive=false;prompts.cancelAll({force:true});unsubscribe();current=null;if(!exiting)close()})
 app.on('before-quit',event=>{if(!exiting){event.preventDefault();close()}})
 const focus=()=>{if(!exiting&&!owned.isDestroyed()){owned.show();owned.focus()}}
 app.on('second-instance',focus);app.on('activate',focus)
 const safe=(action:()=>void)=>()=>{try{assertOwner(owner);if(!exiting)action()}catch{/* Fixed native actions cannot transfer authority to another window. */}}
 const about=safe(()=>{
  if(platform==='darwin'){app.setAboutPanelOptions({applicationName:'玄印写作',applicationVersion:app.getVersion()});app.showAboutPanel()}
  else void prompts.ask({tone:'info',title:'关于玄印写作',message:'玄印写作',detail:`当前版本：${app.getVersion()}`,buttons:[{value:'ok',label:'关闭',variant:'default'}],defaultValue:'ok',cancelValue:'ok'}).catch(()=>{})
 })
 // Native menu templates stay in main. No renderer template, command ID or
 // path is accepted, and quit/close both use the same physical-IO drain.
 const groups:MenuItemConstructorOptions[]=[
  {label:'文件',submenu:[{label:'新建作品',enabled:false},...(platform==='darwin'?[]:[{label:'退出玄印',click:close}])]},
  {label:'编辑',submenu:[{label:'撤销',role:'undo'},{label:'重做',role:'redo'},{type:'separator'},{label:'剪切',role:'cut'},{label:'复制',role:'copy'},{label:'粘贴',role:'paste'},{label:'全选',role:'selectAll'}]},
  {label:'视图',submenu:[{label:'实际大小',role:'resetZoom'},{label:'放大',role:'zoomIn'},{label:'缩小',role:'zoomOut'},{type:'separator'},{label:'进入全屏',role:'togglefullscreen'}]},
  {label:'窗口',submenu:[{label:'最小化',click:safe(()=>owned.minimize())},{label:'关闭窗口',click:safe(close)}]},
  {label:'帮助',submenu:[{label:'关于玄印写作',click:about},{label:'帮助文档',enabled:false}]},
 ]
 if(platform==='darwin')Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'玄印',submenu:[{label:'关于玄印写作',click:about},{type:'separator'},{label:'隐藏玄印',role:'hide'},{label:'隐藏其他',role:'hideOthers'},{label:'显示全部',role:'unhide'},{type:'separator'},{label:'退出玄印',accelerator:'Cmd+Q',click:close}]},...groups]))
 else{if(platform==='win32'){owned.setMenu(null);popup=Menu.buildFromTemplate(groups)}else owned.setMenu(Menu.buildFromTemplate(groups))}
 owned.once('ready-to-show',()=>{if(!exiting&&!owned.isDestroyed())owned.show()})
 // Reserve owner synchronously before load/ready/close callbacks can run.
 const started=controller.start(owner);void started.catch(()=>{})
 try{await owned.loadURL('shakeink://app/');loaded=true}catch(error){await recovery.fail({role:'relocation',kind:'load-url-rejected',code:(error as {code?:number}).code,description:'LOAD_URL_REJECTED',pathShape:'doc'})}
 await started
}
export async function launchRootRelocation(bootstrap:string,_initial:RootRelocationPreflight,recovery?:StartupRecoveryWindowInput):Promise<void>{
 const assertLock=()=>{if(!app.hasSingleInstanceLock())throw Error('LOCK_REQUIRED')}
 assertLock()
 // Recompute authority, rather than trusting a cached startup classification.
 const initial=rootRelocationPreflight(bootstrap)
 if(initial.mode==='none')throw Error('ROOT_RELOCATION_NOT_REQUIRED')
 // In-flight migration/restore history without a pointer warns that a reset
 // also erases the recovery trail; every other blocked cause uses the new copy.
 return openRestrictedWindow(bootstrap,{mode:initial.mode,notice:initial.code==='POINTER_REQUIRED'?'history-needs-recovery':'pointer-invalid',sourcePath:initial.pointer?.root.path??null,recovery})
}
/** Recovery dialog entry for startup classification dialogs and worker startup
 * failures: no preflight gate, always blocked with the reset capability. */
export async function launchStartupRecovery(bootstrap:string,input:{sourcePath:string|null;notice?:RootRelocationNotice}&StartupRecoveryWindowInput):Promise<void>{
 return openRestrictedWindow(bootstrap,{mode:'blocked',notice:input.notice??'pointer-invalid',sourcePath:input.sourcePath,recovery:{recoveryRoot:input.recoveryRoot,home:input.home,isolatedRoot:input.isolatedRoot,family:input.family}})
}
