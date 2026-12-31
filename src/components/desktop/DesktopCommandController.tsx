"use client"
import {useEffect} from "react"
import {toast} from "sonner"
import {useDesktopStore,updateDesktopSettings} from "@/stores/desktop"
import {useTabsStore} from "@/stores/tabs"
import {ShortcutDispatcher} from "@desktop/core/shortcut-dispatch"
import {shortcutScopeEnables,bindingsFor,canonicalKey,capturedKey,shortcutNamespace} from "@desktop/core/shortcuts"
import {desktopCommandCatalog,desktopCommandTargets,desktopCommandTarget,desktopEditorTarget,rememberDesktopCommandTarget} from "@/lib/desktop/command-runtime"
import {useDesktopCommands} from "@/lib/desktop/use-command-target"
import {installInputCommands,isAPIKeyControl} from "@/lib/desktop/input-commands"
import {installTextContextMenu} from '@/lib/desktop/text-context-menu'
import {cancelTextContextMenu,openTextContextMenu,textContextMenuSessionActive} from '@/lib/desktop/text-context-menu-store'
import {textContextCommands} from '@desktop/shared/text-context-menu'
import {useChatStore} from '@/stores/chat'
import {nativeTextEdits} from "@/lib/desktop/native-text-edits"
import {installComposerTextCommands} from "@/lib/desktop/composer-text-commands"
import {commandScope as scope} from "@/lib/desktop/command-scope"
import {textShortcutFor,textShortcutAllowed,type TextShortcutId} from "@/lib/desktop/text-shortcuts"
import {captureTextShortcut,copySpanningSelection} from "@/lib/desktop/text-shortcut-source"

const nativeCommands=[
 "app.settings","app.about","app.quit","app.hide","app.hideOthers","app.showAll",
 "window.close","window.minimize","window.maximize","window.front","view.fullscreen",
 "file.open","file.templates","file.chat",
 "help.website","help.docs","help.faq","help.guide","help.feedback",
]
// The Windows window-local menu is drawn by AppMenuHost. Menu accelerators
// request the host to open a group; macOS/Linux keep their native system menu bars.
const appMenuCommand=(group:string|null)=>()=>{if(useDesktopStore.getState().bootstrap?.platform!=="win32")return;if(group==="app")return;window.dispatchEvent(new CustomEvent("desktop:app-menu",{detail:{group}}))}
const editorCommand=(id:string)=>["view.edit","view.preview","view.split","editor.focus","file.save","file.export"].includes(id)
// Base UI traps focus and makes the background inert without requiring an
// aria-modal attribute. Both dialog roles are an application command barrier.
const dialogSelector='[role="dialog"],[role="alertdialog"]'
export function DesktopCommandController(){
 useDesktopCommands({
  ...Object.fromEntries(nativeCommands.map(id=>[id,async()=>{await window.desktop?.command(id)}])),
  "app.menu":appMenuCommand(null),
  "menu.file":appMenuCommand("file"),
  "menu.edit":appMenuCommand("edit"),
  "menu.view":appMenuCommand("view"),
  "menu.window":appMenuCommand("window"),
  "menu.help":appMenuCommand("help"),
  "menu.app":appMenuCommand("app"),
  "file.close":{enabled:()=>!!useTabsStore.getState().activeTabId,run:()=>{const state=useTabsStore.getState();if(state.activeTabId)state.closeTab(state.activeTabId)}},
  "view.lineNumbers":async()=>{await updateDesktopSettings(before=>({...before,appearance:{...before.appearance,lineNumbers:!before.appearance.lineNumbers}}))},
  "view.wrap":async()=>{await updateDesktopSettings(before=>({...before,appearance:{...before.appearance,wordWrap:!before.appearance.wordWrap}}))},
  "view.zoomIn":async()=>{await updateDesktopSettings(before=>({...before,appearance:{...before.appearance,zoom:Math.min(2,Math.round((before.appearance.zoom+.1)*100)/100)}}))},
  "view.zoomOut":async()=>{await updateDesktopSettings(before=>({...before,appearance:{...before.appearance,zoom:Math.max(.75,Math.round((before.appearance.zoom-.1)*100)/100)}}))},
  "view.zoomReset":async()=>{await updateDesktopSettings(before=>({...before,appearance:{...before.appearance,zoom:1}}))},
 })
 useEffect(()=>{
  const textEdits=nativeTextEdits(document,()=>{if(!window.desktop)throw new Error("本地剪贴板尚未就绪");return window.desktop.readClipboardText()})
  const disposeInputs=installInputCommands({document,nativeEdit:textEdits.run})
  const contextIdentity=()=>{const state=useChatStore.getState();return JSON.stringify([state.accountId,state.conversationId,state.draftId,state.draftNovelId,state.recoveryStatus,state.creatingNovel,state.requestedConversationId,state.newConversationRequested,useTabsStore.getState().activeTabId])}
  const clipboardText={readText:()=>{if(!window.desktop)throw Error('本地剪贴板尚未就绪');return window.desktop.readClipboardText()},writeText:(text:string)=>{if(!window.desktop)throw Error('本地剪贴板尚未就绪');return window.desktop.writeClipboardText(text)},nativeEdit:textEdits.run}
  const textMenuShortcuts=()=>{const bootstrap=useDesktopStore.getState().bootstrap;if(!bootstrap)return undefined;const platform=bootstrap.platform,overrides=bootstrap.settings.shortcuts[shortcutNamespace(platform)],commands=desktopCommandCatalog(platform);const labels:Record<string,string>={};for(const row of textContextCommands){const command=commands.find(entry=>entry.id===row.id),binding=command?bindingsFor(command,overrides)[0]:undefined;if(binding)labels[row.id]=binding}return labels}
 const disposeInputMenu=installTextContextMenu({document,show:request=>openTextContextMenu(request),cancel:id=>{cancelTextContextMenu(id)},
   ...clipboardText,shortcuts:textMenuShortcuts,
   contextIdentity,subscribeContext:listener=>{const chat=useChatStore.subscribe(listener),tabs=useTabsStore.subscribe(listener);return()=>{chat();tabs()}},onError:()=>toast.error('文本菜单操作未完成，请重新选择后重试')})
  const disposeComposer=installComposerTextCommands(document,textEdits.run)
  const dispatcher=new ShortcutDispatcher()
  const nativeFirst=new WeakSet<KeyboardEvent>()
  const focus=(event:Event)=>{if(event.target instanceof HTMLElement)rememberDesktopCommandTarget(event.target);dispatcher.reset()}
  const run=(id:string,target:HTMLElement|null)=>{void desktopCommandTargets.execute(id,editorCommand(id)?desktopEditorTarget():target).then(done=>{if(!done)toast.info("此命令在当前视图不可用")}).catch(error=>toast.error(error instanceof Error?error.message:"命令执行失败"))}
  // docs/598: Cmd/Ctrl+C/V/X/A/Z have no native menu source (menu shortcuts are
  // ignored), so a text key no other binding claims is executed here.
  const textFailed=()=>toast.error("文本操作未完成，请重新选择后重试")
  const textShortcut=(id:TextShortcutId,target:HTMLElement|null,markdown:boolean)=>{
   // Monaco's browser clipboard commands have no usable target row; its own
   // text-context adapter decides read-only and selection.
   if(!markdown){
    const owner=desktopCommandTargets.owner(id,target)
    if(owner==="enabled"){run(id,target);return}
    if(owner==="disabled")return
   }
   const source=captureTextShortcut(target,document,clipboardText)
   // No source: a spanning read-only selection copies; anything else (a dialog
   // barrier, nothing selected) is an intended no-op, not a failure.
   if(!source){copySpanningSelection(document,id);return}
   if(!textShortcutAllowed(source,id))return
   // Copy captured its text at keydown: once written, a later selection change is not a failure.
   let checks=0
   const assertCurrent=()=>{if(id==="text.copy"&&checks++>0)return;if(!source.isCurrent()||document.hasFocus?.()===false)throw Error("文本来源已变化")}
   void Promise.resolve().then(()=>source.execute(id,assertCurrent)).catch(textFailed)
  }
  const textKey=(event:KeyboardEvent,target:HTMLElement|null,bootstrap:NonNullable<ReturnType<typeof useDesktopStore.getState>["bootstrap"]>,afterMonaco=false)=>{
   if(document.querySelector('[data-desktop-recording="true"]')||isAPIKeyControl(target))return false
   const stroke=capturedKey({key:event.key,code:event.code,metaKey:event.metaKey,ctrlKey:event.ctrlKey,altKey:event.altKey,shiftKey:event.shiftKey,isComposing:event.isComposing,repeat:false,keyCode:event.keyCode},bootstrap.platform)
   if(!stroke)return false
   const commands=desktopCommandCatalog(bootstrap.platform),overrides=bootstrap.settings.shortcuts[shortcutNamespace(bootstrap.platform)],currentScope=scope(target)
   const markdown=currentScope==="markdown"
   // In the editor Monaco resolves its own (conditional) bindings first, e.g.
   // suggestWidgetCopy on Cmd+C; the text path runs at bubble time only if it
   // did not consume the key. Monaco owns undo/redo/select-all there.
   if(markdown!==afterMonaco)return false
   const match=textShortcutFor(stroke,commands,overrides,markdown?"none":currentScope)
   if(!match)return false
   if(markdown&&["text.undo","text.redo","text.selectAll"].includes(match.id))return false
   if(dispatcher.waitingFor({commands,overrides,platform:bootstrap.platform,scope:currentScope,focus:target,modal:!!document.querySelector(dialogSelector)}))return false
   dispatcher.reset();event.preventDefault();event.stopImmediatePropagation()
   // Holding Cmd+V must not paste repeatedly (docs/598 §4).
   if(!match.removed&&!event.repeat)textShortcut(match.id,target,markdown)
   return true
  }
  const command=(event:Event)=>{
   dispatcher.reset()
   const id=(event as CustomEvent<string>).detail,target=desktopCommandTarget()
   if(document.querySelector('[data-desktop-recording="true"]'))return
   // Native menus retain the prior editor target. A modal barrier must also
   // apply here, otherwise a menu click edits content behind the dialog.
   if(document.querySelector(dialogSelector)&&(!id.startsWith("text.")||!target?.closest(dialogSelector)))return
   // docs/580 §7.5 (N2): a menu click on 编辑 > 查找 while the worldline panel has focus searches its events.
   // Only a mouse click reaches here for it: the window ignores menu accelerators, so Cmd/Ctrl+F is resolved by keydown.
   const current=scope(target)
   if(id==="md.find"&&(current==="worldline"||current==="worldline-search")){run("worldline.search",target);return}
   if((id.startsWith("md.")||id.startsWith("monaco."))&&!["markdown","preview"].includes(current))return
   run(id,target)
  }
  const keydown=(event:KeyboardEvent,afterNative=false)=>{
   const bootstrap=useDesktopStore.getState().bootstrap
   if(!bootstrap||event.defaultPrevented||event.isComposing||event.keyCode===229){dispatcher.reset();return}
   // 文本菜单会话期间键盘归菜单宿主（docs/644 §4.2）：不得消费 Enter / 方向键。
   if(textContextMenuSessionActive()){dispatcher.reset();return}
   const target=event.target instanceof HTMLElement?event.target:desktopCommandTarget()
   // The active image dialog owns copy/save, including when its menu has focus.
   if(target?.closest('[data-preview-keys]')&&(event.metaKey||event.ctrlKey)&&!event.altKey&&!event.shiftKey&&/^[cs]$/i.test(event.key)){dispatcher.reset();return}
   if(!afterNative&&textKey(event,target,bootstrap))return
   if(target?.closest('[role="menu"],[role="listbox"],[data-slot="select-content"]')){dispatcher.reset();return}
   const recording=!!document.querySelector('[data-desktop-recording="true"]')
   if(recording){dispatcher.reset();return}
   // A focused content tab owns Alt+arrows before global navigation capture.
   if(event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&["ArrowLeft","ArrowRight"].includes(event.key)&&target===document.activeElement&&target?.matches('.content-tabs-track .content-tab[role="tab"]')){dispatcher.reset();return}
   // Escape cancels an in-progress tab drag before any global stop binding.
   if(event.key==="Escape"&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey&&document.querySelector('.content-tabs-track .content-tab-drag-source')){dispatcher.reset();return}
   // The active relationship canvas clears its selection before collapsing.
   // Let its handler run instead of consuming Escape as the global stop command.
   if(event.key==="Escape"&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey&&
     (document.querySelector('.crg[data-expanded],[data-graph-peek]')||target?.closest('.crg:has(.crg-selection button)'))){dispatcher.reset();return}
   // Escape belongs to the top dialog/menu (including its nested widgets),
   // even when an ordinary input's cancel binding was removed or rebound.
   // An open context menu may leave focus on its row, so check the open menu itself.
   if(document.querySelector(dialogSelector+',[role="menu"][data-open]')&&event.key==="Escape"&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey){dispatcher.reset();return}
   const currentScope=scope(target),commands=desktopCommandCatalog(bootstrap.platform),overrides=bootstrap.settings.shortcuts[shortcutNamespace(bootstrap.platform)]
   const stroke=capturedKey({...event,key:event.key,code:event.code,metaKey:event.metaKey,ctrlKey:event.ctrlKey,altKey:event.altKey,shiftKey:event.shiftKey,isComposing:event.isComposing,repeat:false,keyCode:event.keyCode},bootstrap.platform)
   if(!stroke){if(!["Control","Shift","Alt","Meta","AltGraph"].includes(event.key))dispatcher.reset();return}
   const normalized=canonicalKey(stroke)
   const modal=!!document.querySelector(dialogSelector)
   const pending=dispatcher.waitingFor({commands,overrides,platform:bootstrap.platform,scope:currentScope,focus:target,modal})
   const matchesStroke=(binding:string)=>{const strokes=canonicalKey(binding).split(" ");return strokes[0]===normalized||pending&&strokes.includes(normalized)}
   const active=commands.filter(command=>shortcutScopeEnables(currentScope,command.scope,modal))
   const globalMatch=active.some(command=>command.scope==="global"&&bindingsFor(command,overrides).some(matchesStroke))
   const customized=active.some(command=>{
    if(!Object.hasOwn(overrides,command.id))return false
    const defaults=command.defaults.map(canonicalKey),confirmed=bindingsFor(command,overrides).map(canonicalKey)
    return [...defaults.filter(binding=>!confirmed.includes(binding)),...confirmed.filter(binding=>!defaults.includes(binding))].some(matchesStroke)
   })
   const composerMatch=currentScope==="composer"&&active.some(command=>command.scope==="composer"&&desktopCommandTargets.enabled(command.id,target)&&bindingsFor(command,overrides).some(matchesStroke))
   const previewMatch=currentScope==="preview"&&active.some(command=>command.scope==="text"&&desktopCommandTargets.enabled(command.id,target)&&bindingsFor(command,overrides).some(matchesStroke))
   const keyClipboardMatch=isAPIKeyControl(target)&&active.some(command=>["text.copy","text.cut","text.paste","text.pastePlain"].includes(command.id)&&bindingsFor(command,overrides).some(matchesStroke))
   const markdownMatch=(currentScope==="markdown"||currentScope==="preview")&&active.some(command=>command.scope==="markdown"&&command.id.startsWith("md.")&&!(command as {monacoBindings?:unknown[]}).monacoBindings?.length&&desktopCommandTargets.enabled(command.id,target)&&bindingsFor(command,overrides).some(matchesStroke))
   // docs/580 §7.5: worldline-scope commands (worldline.search) run from the worldline canvas and its search box.
   const worldlineMatch=(currentScope==="worldline"||currentScope==="worldline-search")&&active.some(command=>command.scope==="worldline"&&desktopCommandTargets.enabled(command.id,target)&&bindingsFor(command,overrides).some(matchesStroke))
   // Chromium/Monaco retain native movement, IME, when-expressions and undo
   // for untouched local bindings. Only custom/removed keys need interception.
   if(currentScope!=="none"&&!globalMatch&&!customized&&!composerMatch&&!markdownMatch&&!previewMatch&&!keyClipboardMatch&&!worldlineMatch){dispatcher.reset();return}
   // Monaco resolves its own untouched chords/when clauses first. A global
   // fallback may run at bubble time only if the editor did not consume it.
   if(currentScope==="markdown"&&globalMatch&&!customized&&!markdownMatch&&!pending&&!afterNative){dispatcher.reset();nativeFirst.add(event);return}
   // The macOS system owns the menu-bar focus shortcut.
   if(bootstrap.platform==="darwin"&&normalized===canonicalKey("Ctrl+F2")){dispatcher.reset();return}
   const result=dispatcher.key(event,{commands:afterNative?commands.filter(command=>command.scope==="global"):commands,overrides,platform:bootstrap.platform,scope:currentScope,focus:target,modal,
    enabled:id=>desktopCommandTargets.enabled(id,editorCommand(id)?desktopEditorTarget():target),repeatable:id=>id.startsWith("input.")||/^md\.(move|duplicate|indent|outdent|delete|findNext|findPrevious)/.test(id)})
   if(result.kind==="none")return
   event.preventDefault();event.stopImmediatePropagation()
   if(result.kind==="run")run(result.id,target)
  }
  const clear=()=>dispatcher.reset()
  const bubble=(event:KeyboardEvent)=>{
   if(nativeFirst.delete(event)){keydown(event,true);return}
   const bootstrap=useDesktopStore.getState().bootstrap
   if(!bootstrap||event.defaultPrevented||event.isComposing||event.keyCode===229)return
   if(textContextMenuSessionActive())return
   const target=event.target instanceof HTMLElement?event.target:desktopCommandTarget()
   textKey(event,target,bootstrap,true)
  }
  document.addEventListener("focusin",focus,true);document.addEventListener("pointerdown",focus,true)
  window.addEventListener("keydown",keydown,true);window.addEventListener("keydown",bubble);window.addEventListener("blur",clear)
  window.addEventListener("desktop:command",command)
  return()=>{disposeInputMenu();disposeInputs();disposeComposer();textEdits.dispose();document.removeEventListener("focusin",focus,true);document.removeEventListener("pointerdown",focus,true);window.removeEventListener("keydown",keydown,true);window.removeEventListener("keydown",bubble);window.removeEventListener("blur",clear);window.removeEventListener("desktop:command",command)}
 },[])
 return null
}
